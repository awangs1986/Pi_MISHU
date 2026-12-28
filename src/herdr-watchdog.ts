import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { HerdrSupervisor, herdrSupervisorAvailable, type HerdrAgentReport, type HerdrCommandRunner } from "./herdr-supervisor.ts";
import { isMishuMasterWorkspace } from "./mishu-routing.ts";
import type { ApprovalAction } from "./approval-router.ts";
import { ActivityPresenter } from "./activity-presenter.ts";

export const DEFAULT_WATCHDOG_THRESHOLD_MS = 15 * 60 * 1_000;
export const DEFAULT_WATCHDOG_POLL_MS = 30 * 1_000;

export interface WatchdogTarget {
  paneId: string;
  workspaceId: string;
  workspaceLabel: string;
  agent: string;
  cwd: string;
}

export interface HerdrAgentAssignment {
  assignmentId: string;
  target: WatchdogTarget;
  task: string;
  assignedAt: string;
  activeObserved: boolean;
}

export interface HerdrAgentTaskReport {
  assignment: HerdrAgentAssignment;
  terminalStatus: "idle" | "done" | "orphaned";
  output: string;
  observedAt: string;
}

export interface HerdrTaskNotification {
  notificationId: string;
  report: HerdrAgentTaskReport;
  createdAt: string;
  deliveredAt?: string;
}

export interface HerdrCoordinationStateV1 {
  version: 1;
  assignments: HerdrAgentAssignment[];
  notifications: HerdrTaskNotification[];
}

export interface HerdrCoordinationStateStore {
  load(): HerdrCoordinationStateV1 | undefined;
  save(state: HerdrCoordinationStateV1): void;
}

export interface HerdrAssignmentTrackerOptions {
  now?: () => number;
  id?: () => string;
  store?: HerdrCoordinationStateStore;
}

/** Keeps only Mishu-authored Herdr work in scope and durably owns terminal notification delivery. */
export class HerdrAssignmentTracker {
  private readonly assignments = new Map<string, HerdrAgentAssignment>();
  private readonly notifications = new Map<string, HerdrTaskNotification>();
  private readonly now: () => number;
  private readonly id: () => string;
  private store?: HerdrCoordinationStateStore;

  constructor(options: HerdrAssignmentTrackerOptions = {}) {
    this.now = options.now ?? Date.now;
    this.id = options.id ?? (() => `herdr-assignment:${this.now().toString(36)}:${this.assignments.size + 1}`);
    if (options.store !== undefined) this.attachStore(options.store);
  }

  attachStore(store: HerdrCoordinationStateStore): void {
    this.store = store;
    const state = store.load();
    if (state?.version === 1) {
      this.assignments.clear();
      this.notifications.clear();
      for (const assignment of state.assignments) this.assignments.set(assignment.target.paneId, { ...assignment, target: { ...assignment.target } });
      for (const notification of state.notifications) this.notifications.set(notification.notificationId, structuredClone(notification));
    }
    this.persist();
  }

  private persist(): void {
    this.store?.save({ version: 1, assignments: this.list(), notifications: [...this.notifications.values()].map((item) => structuredClone(item)) });
  }

  track(target: WatchdogTarget, task: string, options: { activeObserved?: boolean } = {}): HerdrAgentAssignment {
    const normalized = task.trim();
    if (normalized === "") throw new Error("Herdr assignment task must not be empty");
    const duplicate = this.list().find((item) => item.task === normalized && item.target.paneId !== target.paneId);
    if (duplicate !== undefined) throw new Error(`Herdr Assignment already has an active executor: ${duplicate.target.paneId}`);
    const assignment: HerdrAgentAssignment = {
      assignmentId: this.id(),
      target,
      task: normalized,
      assignedAt: new Date(this.now()).toISOString(),
      activeObserved: options.activeObserved ?? false,
    };
    this.assignments.set(target.paneId, assignment);
    this.persist();
    return assignment;
  }

  activeFor(paneId: string): HerdrAgentAssignment | undefined { return this.assignments.get(paneId); }
  markActive(paneId: string): void {
    const assignment = this.assignments.get(paneId);
    if (assignment !== undefined && !assignment.activeObserved) { assignment.activeObserved = true; this.persist(); }
  }
  settle(paneId: string, terminal?: Omit<HerdrAgentTaskReport, "assignment">): HerdrAgentAssignment | undefined {
    const assignment = this.assignments.get(paneId);
    if (assignment === undefined) return undefined;
    this.assignments.delete(paneId);
    if (terminal !== undefined) {
      const notificationId = `${assignment.assignmentId}:terminal`;
      if (!this.notifications.has(notificationId)) {
        this.notifications.set(notificationId, {
          notificationId,
          report: { assignment: structuredClone(assignment), ...terminal },
          createdAt: terminal.observedAt,
        });
      }
    }
    this.persist();
    return assignment;
  }
  reconcileLivePanes(livePaneIds: ReadonlySet<string>, observedAt = new Date(this.now()).toISOString()): void {
    for (const assignment of this.list()) {
      if (livePaneIds.has(assignment.target.paneId)) continue;
      this.settle(assignment.target.paneId, {
        terminalStatus: "orphaned",
        output: `Herdr pane disappeared before the Assignment reached a terminal state: ${assignment.target.paneId}`,
        observedAt,
      });
    }
  }
  pendingNotifications(): HerdrTaskNotification[] { return [...this.notifications.values()].filter((item) => item.deliveredAt === undefined).map((item) => structuredClone(item)); }
  markNotificationDelivered(notificationId: string): void {
    const notification = this.notifications.get(notificationId);
    if (notification === undefined || notification.deliveredAt !== undefined) return;
    this.notifications.set(notificationId, { ...notification, deliveredAt: new Date(this.now()).toISOString() });
    this.persist();
  }
  list(): HerdrAgentAssignment[] { return [...this.assignments.values()].map((item) => ({ ...item, target: { ...item.target } })); }
  clear(): void { this.assignments.clear(); this.persist(); }
}

function safeReportText(value: string, limit: number): string {
  return value
    .replace(/\u001B\[[0-?]*[ -/]*[@-~]/gu, "")
    .replace(/-----BEGIN [^-]+PRIVATE KEY-----[\s\S]*?-----END [^-]+PRIVATE KEY-----/giu, "<REDACTED PRIVATE KEY>")
    .replace(/([A-Z0-9_-]*(?:TOKEN|PASSWORD|PASSWD|SECRET|PRIVATE[_-]?KEY|ACCESS[_-]?KEY|API[_-]?KEY)[A-Z0-9_-]*\s*[=:]\s*)(?:"[^"]*"|'[^']*'|\S+)/giu, "$1<REDACTED>")
    .slice(-limit);
}

export function summarizeAgentOutput(value: string, maxLines = 12, maxChars = 1_200): string {
  const safe = safeReportText(value, Math.max(maxChars * 4, maxChars));
  const lines = safe.split(/\r?\n/u).filter((line) => line.trim() !== "");
  const selected = lines.slice(-Math.max(1, maxLines)).join("\n");
  const excerpt = safeReportText(selected, maxChars);
  return lines.length > maxLines ? `[Earlier terminal output omitted; read it on demand]\n${excerpt}` : excerpt;
}

export function formatHerdrAgentTaskReport(report: HerdrAgentTaskReport): string {
  const activity = new ActivityPresenter().present({
    activityId: report.assignment.assignmentId,
    kind: "herdr-assignment",
    state: report.terminalStatus === "orphaned" ? "orphaned" : "completed",
    summary: `${report.assignment.target.workspaceLabel} · ${report.assignment.target.paneId}`,
    businessOutcome: "unverified",
    evidence: safeReportText(report.output.trim() || "（无输出）", 4_000),
  });
  return [
    activity.headline,
    activity.text,
    `原任务：${safeReportText(report.assignment.task, 500)}`,
    `终态：${report.terminalStatus}`,
    `assignmentId：${report.assignment.assignmentId}`,
  ].join("\n");
}

export interface WatchdogAlert {
  watchdogId: string;
  target: WatchdogTarget;
  status: "working" | "blocked" | "unknown";
  stagnantMs: number;
  lastProgressAt: string;
  lastOutputAt?: string;
  output: string;
  processState?: string;
  diagnosis: string;
  recommendations: string[];
  observedAt: string;
}

export interface WatchdogReader {
  list(signal?: AbortSignal): Promise<HerdrAgentReport[]>;
  readOutput(target: WatchdogTarget, signal?: AbortSignal): Promise<string>;
  readProcessState?(target: WatchdogTarget, signal?: AbortSignal): Promise<string | undefined>;
}

export interface WatchdogTimerApi {
  setInterval(handler: () => void, delayMs: number): ReturnType<typeof setInterval>;
  clearInterval(handle: ReturnType<typeof setInterval>): void;
}

export interface WatchdogBlockedEvent {
  target: WatchdogTarget;
  output: string;
  promptIdentity: string;
  outputFingerprint: string;
}

export interface HerdrWatchdogOptions {
  thresholdMs?: number;
  pollMs?: number;
  now?: () => number;
  timers?: WatchdogTimerApi;
  assignments?: HerdrAssignmentTracker;
  onSettled?(report: HerdrAgentTaskReport): void | Promise<void>;
  onBlocked?(event: WatchdogBlockedEvent): void | Promise<void>;
  onBlockedCleared?(target: WatchdogTarget): void | Promise<void>;
  onSnapshot?(reports: HerdrAgentReport[]): void | Promise<void>;
}

interface RecordState {
  target: WatchdogTarget;
  status: HerdrAgentReport["agent_status"];
  startedAt: number;
  lastProgressAt: number;
  lastOutputAt: number | undefined;
  outputFingerprint: string | undefined;
  alertedAt: number | undefined;
  blockedNotified: boolean;
  blockedGeneration: number;
}

function targetOf(report: HerdrAgentReport): WatchdogTarget {
  return {
    paneId: report.pane_id,
    workspaceId: report.workspace_id,
    workspaceLabel: report.workspace_label,
    agent: report.agent,
    cwd: report.foreground_cwd ?? report.cwd,
  };
}

export function watchdogOutputFingerprint(value: string): string {
  let hash = 2166136261;
  for (const char of value) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  return `${hash >>> 0}:${value.length}`;
}

export function isApprovalPrompt(output: string): boolean {
  return /(?:\by\s*\/\s*n\b|\byes\s*\/\s*no\b|\bapproval\s+\d+\s+of\s+\d+\b|\bwaiting\s+for\s+(?:an?\s+)?approval\b|\bapproval\s+(?:is\s+)?required\b|\bpermission\s+(?:is\s+)?required\b|\ballow\s+this\b[^\n?]*\?|(?:是否|请)(?:批准|审批|授权|允许|拒绝)|(?:等待|需要|请求)(?:权限)?(?:批准|审批|授权|许可))/iu.test(output);
}

export function inferApprovalDetails(output: string): { operation?: string; command?: string; reason?: string } {
  const lines = output.split(/\r?\n/u).map((line) => line.trim()).filter(Boolean);
  const command = lines.find((line) => /^(?:command|cmd|命令|执行)\s*[:：]/iu.test(line))?.replace(/^(?:command|cmd|命令|执行)\s*[:：]\s*/iu, "")
    ?? lines.find((line) => /(?:rm\s+-rf|sudo\s|chmod\s|curl\s|powershell|secret|token)/iu.test(line));
  const reason = lines.find((line) => /^(?:reason|risk|原因|风险)\s*[:：]/iu.test(line))?.replace(/^(?:reason|risk|原因|风险)\s*[:：]\s*/iu, "");
  const operation = lines.find((line) => /(?:permission|approval|allow|deny|授权|审批|确认)/iu.test(line));
  return {
    ...(operation === undefined ? {} : { operation: safeReportText(operation, 500) }),
    ...(command === undefined ? {} : { command: safeReportText(command, 500) }),
    ...(reason === undefined ? {} : { reason: safeReportText(reason, 500) }),
  };
}

function diagnosis(output: string, processState: string | undefined, status: WatchdogAlert["status"]): string {
  const text = `${output}\n${processState ?? ""}`.toLocaleLowerCase();
  if (/(?:y\/n|yes\/no|press enter|waiting for input|permission|approval|allow|deny|批准|授权|确认)/u.test(text)) return "疑似等待终端输入或权限审批";
  if (/(?:etimedout|timeout|timed out|连接超时|网络超时|retrying|重试)/u.test(text)) return "疑似网络请求超时或反复重试";
  if (/(?:deadlock|lock wait|等待锁|锁竞争|mutex|semaphore)/u.test(text)) return "疑似锁竞争或死锁";
  if (/(?:compil|building|linking|cargo|npm run build|正在编译|构建)/u.test(text)) return "疑似长时间编译/构建，需结合进程状态判断";
  if (status === "blocked") return "Herdr 已报告 blocked，但现场输出未给出明确原因";
  if (output.trim() === "") return "Agent 长时间无屏幕输出，可能终端挂起或进程静默卡死";
  return "状态与输出均无进展，疑似静默卡死或后台循环";
}

export function formatWatchdogAlert(alert: WatchdogAlert): string {
  const minutes = Math.floor(alert.stagnantMs / 60_000);
  return [
    "⚠️ Agent Watchdog 长时间无反馈预警",
    `Agent：${alert.target.agent} · ${alert.target.workspaceLabel} · ${alert.target.paneId}`,
    `状态：${alert.status}；已停滞：${minutes} 分钟以上`,
    `最后进展：${alert.lastProgressAt}`,
    `诊断：${alert.diagnosis}`,
    ...(alert.processState === undefined ? [] : [`进程状态：${alert.processState}`]),
    `当前输出：\n${alert.output.trim() === "" ? "（无输出）" : alert.output}`,
    `处理建议：${alert.recommendations.join(" / ")}`,
    `watchdogId：${alert.watchdogId}`,
  ].join("\n");
}

export class HerdrWatchdogManager {
  private readonly records = new Map<string, RecordState>();
  private readonly reader: WatchdogReader;
  private readonly notify: (alert: WatchdogAlert) => void | Promise<void>;
  private readonly thresholdMs: number;
  private readonly pollMs: number;
  private readonly now: () => number;
  private readonly timers: WatchdogTimerApi;
  private readonly assignments: HerdrAssignmentTracker | undefined;
  private readonly onSettled: ((report: HerdrAgentTaskReport) => void | Promise<void>) | undefined;
  private readonly onBlocked: ((event: WatchdogBlockedEvent) => void | Promise<void>) | undefined;
  private readonly onBlockedCleared: ((target: WatchdogTarget) => void | Promise<void>) | undefined;
  private readonly onSnapshot: ((reports: HerdrAgentReport[]) => void | Promise<void>) | undefined;
  private timer: ReturnType<typeof setInterval> | undefined;
  private tickPromise: Promise<void> | undefined;
  private tickController: AbortController | undefined;
  private disposed = false;

  constructor(
    reader: WatchdogReader,
    notify: (alert: WatchdogAlert) => void | Promise<void>,
    options: HerdrWatchdogOptions = {},
  ) {
    this.reader = reader;
    this.notify = notify;
    this.thresholdMs = Math.max(1, options.thresholdMs ?? DEFAULT_WATCHDOG_THRESHOLD_MS);
    this.pollMs = Math.max(1, options.pollMs ?? DEFAULT_WATCHDOG_POLL_MS);
    this.now = options.now ?? Date.now;
    this.timers = options.timers ?? { setInterval, clearInterval };
    this.assignments = options.assignments;
    this.onSettled = options.onSettled;
    this.onBlocked = options.onBlocked;
    this.onBlockedCleared = options.onBlockedCleared;
    this.onSnapshot = options.onSnapshot;
  }

  async start(signal?: AbortSignal): Promise<void> {
    if (this.disposed) throw new Error("Herdr watchdog has been disposed");
    if (this.timer === undefined) {
      this.timer = this.timers.setInterval(() => { void this.tick().catch(() => undefined); }, this.pollMs);
      this.timer.unref?.();
    }
    try {
      await this.tick(signal);
    } catch (error) {
      await this.dispose();
      throw error;
    }
  }

  async tick(signal?: AbortSignal): Promise<void> {
    if (this.disposed || this.tickPromise !== undefined) return;
    const controller = new AbortController();
    const activeSignal = signal === undefined
      ? controller.signal
      : AbortSignal.any([controller.signal, signal]);
    this.tickController = controller;
    const execution = Promise.resolve().then(() => this.runTick(activeSignal));
    this.tickPromise = execution;
    try {
      await execution;
    } finally {
      if (!controller.signal.aborted) controller.abort(new Error("Herdr watchdog tick completed"));
      if (this.tickPromise === execution) this.tickPromise = undefined;
      if (this.tickController === controller) this.tickController = undefined;
    }
  }

  private async runTick(signal: AbortSignal): Promise<void> {
    if (this.disposed || signal.aborted) return;
    let reports: HerdrAgentReport[];
    try {
      reports = await this.reader.list(signal);
    } catch (error) {
      if (this.disposed || signal.aborted) return;
      throw error;
    }
    if (this.disposed || signal.aborted) return;
    await Promise.resolve(this.onSnapshot?.(reports)).catch(() => undefined);
    if (this.disposed || signal.aborted) return;

    const seen = new Set<string>();
    for (const report of reports) {
      if (this.disposed || signal.aborted) return;
      if (report.current) continue;
      seen.add(report.pane_id);
      const target = targetOf(report);
      const now = this.now();
      const state = this.records.get(report.pane_id) ?? {
        target,
        status: report.agent_status,
        startedAt: now,
        lastProgressAt: now,
        lastOutputAt: undefined,
        outputFingerprint: undefined,
        alertedAt: undefined,
        blockedNotified: false,
        blockedGeneration: 0,
      };
      const previousStatus = state.status;
      const statusChanged = previousStatus !== report.agent_status;
      state.target = target;
      state.status = report.agent_status;
      if (statusChanged) {
        const wasBlocked = previousStatus === "blocked";
        state.lastProgressAt = now;
        state.alertedAt = undefined;
        state.blockedNotified = false;
        if (wasBlocked && report.agent_status !== "blocked" && this.onBlockedCleared !== undefined) {
          await Promise.resolve(this.onBlockedCleared(state.target)).catch(() => undefined);
          if (this.disposed || signal.aborted) return;
        }
      }

      let output = "";
      try {
        output = await this.reader.readOutput(target, signal);
      } catch (error) {
        if (this.disposed || signal.aborted) return;
        throw error;
      }
      if (this.disposed || signal.aborted) return;
      const nextFingerprint = watchdogOutputFingerprint(output);
      const outputChanged = state.outputFingerprint !== undefined && state.outputFingerprint !== nextFingerprint;
      if (outputChanged) {
        state.lastProgressAt = now;
        state.lastOutputAt = now;
        state.alertedAt = undefined;
      } else if (state.outputFingerprint === undefined) {
        state.lastOutputAt = now;
      }
      state.outputFingerprint = nextFingerprint;

      if (report.agent_status === "blocked" && state.blockedNotified && outputChanged) {
        state.blockedNotified = false;
        if (this.onBlockedCleared !== undefined) {
          await Promise.resolve(this.onBlockedCleared(state.target)).catch(() => undefined);
          if (this.disposed || signal.aborted) return;
        }
      }
      if (report.agent_status === "blocked" && !state.blockedNotified && isApprovalPrompt(output)) {
        state.blockedNotified = true;
        state.blockedGeneration += 1;
        if (this.onBlocked !== undefined) {
          await Promise.resolve(this.onBlocked({
            target,
            output,
            promptIdentity: `${target.paneId}:${state.blockedGeneration}:${nextFingerprint}`,
            outputFingerprint: nextFingerprint,
          })).catch(() => undefined);
          if (this.disposed || signal.aborted) return;
        }
      }
      if (this.disposed || signal.aborted) return;
      this.records.set(report.pane_id, state);
      const stagnantMs = now - state.lastProgressAt;
      const terminal = report.agent_status === "idle" || report.agent_status === "done";
      const active = report.agent_status === "working" || report.agent_status === "blocked";
      if (active) this.assignments?.markActive(report.pane_id);
      const trackedAssignment = this.assignments?.activeFor(report.pane_id);
      const assignmentReady = trackedAssignment?.activeObserved === true;
      if (terminal && assignmentReady && trackedAssignment !== undefined) {
        const taskReport: HerdrAgentTaskReport = {
          assignment: trackedAssignment,
          terminalStatus: report.agent_status as "idle" | "done",
          output: summarizeAgentOutput(output),
          observedAt: new Date(now).toISOString(),
        };
        this.assignments?.settle(report.pane_id, {
          terminalStatus: taskReport.terminalStatus,
          output: taskReport.output,
          observedAt: taskReport.observedAt,
        });
        if (this.onSettled !== undefined) {
          try {
            await Promise.resolve(this.onSettled(taskReport));
            this.assignments?.markNotificationDelivered(`${trackedAssignment.assignmentId}:terminal`);
          } catch {
            // The persisted Outbox remains pending for replay after reload.
          }
          if (this.disposed || signal.aborted) return;
        }
      }
      if (terminal || stagnantMs < this.thresholdMs || state.alertedAt !== undefined) continue;

      let processState: string | undefined;
      try {
        processState = await this.reader.readProcessState?.(target, signal);
      } catch {
        if (this.disposed || signal.aborted) return;
        processState = undefined;
      }
      if (this.disposed || signal.aborted) return;
      const alert: WatchdogAlert = {
        watchdogId: `watchdog:${report.pane_id}:${state.lastProgressAt}`,
        target,
        status: report.agent_status === "blocked" ? "blocked" : report.agent_status === "working" ? "working" : "unknown",
        stagnantMs,
        lastProgressAt: new Date(state.lastProgressAt).toISOString(),
        ...(state.lastOutputAt === undefined ? {} : { lastOutputAt: new Date(state.lastOutputAt).toISOString() }),
        output: summarizeAgentOutput(output),
        ...(processState === undefined ? {} : { processState: summarizeAgentOutput(processState, 6, 600) }),
        diagnosis: diagnosis(output, processState, report.agent_status === "blocked" ? "blocked" : "working"),
        recommendations: ["继续等待", "人工检查", "重试任务", "发送中断/重启"],
        observedAt: new Date(now).toISOString(),
      };
      state.alertedAt = now;
      await Promise.resolve(this.notify(alert)).catch(() => undefined);
      if (this.disposed || signal.aborted) return;
    }

    for (const [paneId, state] of this.records) {
      if (this.disposed || signal.aborted) return;
      if (seen.has(paneId)) continue;
      if (state.status === "blocked" && state.blockedNotified && this.onBlockedCleared !== undefined) {
        await Promise.resolve(this.onBlockedCleared(state.target)).catch(() => undefined);
        if (this.disposed || signal.aborted) return;
      }
      this.records.delete(paneId);
    }
  }

  list(): WatchdogTarget[] { return [...this.records.values()].map((state) => state.target); }

  async dispose(): Promise<void> {
    if (!this.disposed) {
      this.disposed = true;
      if (this.timer !== undefined) this.timers.clearInterval(this.timer);
      this.timer = undefined;
      this.tickController?.abort(new Error("Herdr watchdog disposed"));
      this.records.clear();
      this.assignments?.clear();
    }
    await this.tickPromise?.catch(() => undefined);
    this.records.clear();
  }
}

export interface HerdrWatchdogRegistrationOptions {
  thresholdMs?: number;
  pollMs?: number;
  onAlert?: (alert: WatchdogAlert) => void | Promise<void>;
  onBlocked?: (input: WatchdogBlockedEvent & { respond(action: ApprovalAction): Promise<void> }) => void | Promise<void>;
  onBlockedCleared?: (target: WatchdogTarget) => void | Promise<void>;
}

function numericEnv(env: NodeJS.ProcessEnv, name: string, fallback: number): number {
  const parsed = Number(env[name]);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export async function respondToHerdrApproval(
  runner: HerdrCommandRunner,
  target: Pick<WatchdogTarget, "paneId">,
  action: ApprovalAction,
  signal?: AbortSignal,
): Promise<void> {
  if (action !== "once" && action !== "deny") {
    throw new Error("Herdr terminal approval relay only supports once or deny");
  }
  const key = action === "deny" ? "n" : "y";
  signal?.throwIfAborted();
  const result = await runner.run(["pane", "send-keys", target.paneId, key], {
    signal,
    timeoutMs: 15_000,
  });
  if (result.code !== 0) {
    throw new Error(result.stderr.trim() || result.stdout.trim() || `herdr pane send-keys failed with exit ${result.code}`);
  }
}

export function registerHerdrWatchdog(
  pi: ExtensionAPI,
  env: NodeJS.ProcessEnv = process.env,
  options: HerdrWatchdogRegistrationOptions = {},
): () => void | Promise<void> {
  if (
    !herdrSupervisorAvailable(env)
    || !isMishuMasterWorkspace(env)
    || env["PICODE_HERDR_WATCHDOG"] === "0"
  ) return () => {};
  const runner: HerdrCommandRunner = {
    async run(args, runOptions) {
      const result = await pi.exec("herdr", [...args], {
        timeout: runOptions.timeoutMs,
        ...(runOptions.signal === undefined ? {} : { signal: runOptions.signal }),
      });
      return { stdout: result.stdout, stderr: result.stderr, code: result.code };
    },
  };
  const supervisor = new HerdrSupervisor(runner, env.HERDR_PANE_ID);
  const manager = new HerdrWatchdogManager({
    list: (signal) => supervisor.list(signal),
    readOutput: async (target, signal) => {
      const screen = await runner.run(["agent", "read", target.paneId, "--source", "screen", "--lines", "32"], { signal, timeoutMs: 15_000 });
      if (screen.code === 0 && screen.stdout.trim() !== "") return screen.stdout;
      const recent = await runner.run(["agent", "read", target.paneId, "--source", "recent-unwrapped", "--lines", "32"], { signal, timeoutMs: 15_000 });
      return recent.code === 0 ? recent.stdout : recent.stderr;
    },
    readProcessState: async (target, signal) => {
      const result = await runner.run(["agent", "read", target.paneId, "--source", "process", "--lines", "12"], { signal, timeoutMs: 10_000 });
      return result.code === 0 ? result.stdout.trim() || undefined : undefined;
    },
  }, async (alert) => {
    // Watchdog diagnostics are passive: external sinks may persist or forward
    // them, but routine monitoring never injects chat or wakes the master model.
    await options.onAlert?.(alert);
  }, {
    thresholdMs: options.thresholdMs ?? numericEnv(env, "PICODE_HERDR_WATCHDOG_MS", DEFAULT_WATCHDOG_THRESHOLD_MS),
    pollMs: options.pollMs ?? numericEnv(env, "PICODE_HERDR_WATCHDOG_POLL_MS", DEFAULT_WATCHDOG_POLL_MS),
    onBlocked: (event) => options.onBlocked?.({
      ...event,
      respond: (action) => respondToHerdrApproval(runner, event.target, action),
    }),
    ...(options.onBlockedCleared === undefined ? {} : { onBlockedCleared: options.onBlockedCleared }),
  });

  const onStart = (): void => { void manager.start().catch(() => undefined); };
  pi.on("session_start", onStart);
  const onShutdown = async (): Promise<void> => manager.dispose();
  pi.on("session_shutdown", onShutdown);
  return onShutdown;
}