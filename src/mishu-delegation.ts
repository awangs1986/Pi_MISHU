import { createHash, randomUUID } from "node:crypto";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { StringEnum } from "./enum-schema.ts";
import { Type } from "typebox";
import type { MishuRoleRoute } from "./config.ts";
import { ActivityPresenter, type ActivityState } from "./activity-presenter.ts";
import { redactContinuityText } from "./continuity.ts";
import { assertSafeAgentHandoffText, DEFAULT_AGENT_HANDOFF_MAX_CHARS } from "./message-bus.ts";

const SUBAGENT_ASYNC_COMPLETE_EVENT = "subagent:async-complete";
const REQUEST_EVENT = "subagents:rpc:v1:request";
const REPLY_PREFIX = "subagents:rpc:v1:reply:";
const RPC_TIMEOUT_MS = 10_000;

export type MishuSecretaryRole = "secretary-2" | "secretary-3" | "monitor" | "researcher";
export type MishuDelegationState = "dispatching" | "running" | "completed" | "failed" | "stopped" | "orphaned";

export interface MishuDelegationRecord {
  delegationId: string;
  runId?: string;
  role: MishuSecretaryRole;
  task: string;
  coordinationId?: string;
  fingerprint?: string;
  retryOf?: string;
  state: MishuDelegationState;
  dispatchedAt: string;
  completedAt?: string;
  summary?: string;
  notificationDelivered?: boolean;
}

export interface MishuPersistentStateV1 {
  version: 1;
  records: MishuDelegationRecord[];
}

export interface MishuDelegationStateStore {
  load(): MishuPersistentStateV1 | undefined;
  save(state: MishuPersistentStateV1): void;
}

export interface MishuDelegationLaunch {
  agent: string;
  task: string;
  async: true;
  clarify: false;
  context: "fresh";
  notifyChannels: readonly ["event", "async", "intercom"];
  cwd?: string;
  model?: string;
  skill?: string[];
}

export interface MishuDelegationBridge {
  spawn(input: MishuDelegationLaunch): Promise<{ runId: string }>;
  stop(runId: string): Promise<void>;
  steer?(runId: string, message: string): Promise<void>;
  dispose(): void;
}

export interface MishuAsyncCompleteEvent {
  runId?: string;
  status?: string;
  summary?: string;
  finalOutput?: string;
  error?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function runIdFromData(value: unknown): string | undefined {
  if (!isRecord(value)) return undefined;
  const details = isRecord(value.details) ? value.details : undefined;
  const runId = details?.asyncId ?? details?.runId;
  return typeof runId === "string" && runId !== "" ? runId : undefined;
}

function boundedContactText(value: string, label: string): string {
  const redacted = redactContinuityText(value.trim());
  assertSafeAgentHandoffText(redacted);
  if (Array.from(redacted).length > DEFAULT_AGENT_HANDOFF_MAX_CHARS) {
    throw new Error(`${label} exceeds ${DEFAULT_AGENT_HANDOFF_MAX_CHARS} characters; store raw evidence as a Handoff Artifact`);
  }
  return redacted;
}

function resultText(value: unknown): string | undefined {
  if (!isRecord(value)) return undefined;
  for (const key of ["finalOutput", "summary", "error"]) {
    if (typeof value[key] !== "string" || value[key] === "") continue;
    try {
      return boundedContactText(value[key] as string, "delegation result");
    } catch {
      return "Delegation result was withheld by the bounded Agent Handoff policy; inspect the source run on demand.";
    }
  }
  return undefined;
}

export function formatDelegationReport(record: MishuDelegationRecord): string {
  const roleLabel = record.role === "secretary-2" ? "小秘书 2" : record.role === "secretary-3" ? "小秘书 3" : record.role;
  const state: ActivityState = record.state === "completed" ? "completed" : record.state === "stopped" ? "stopped" : record.state === "orphaned" ? "orphaned" : "failed";
  const activity = new ActivityPresenter().present({
    activityId: record.delegationId,
    kind: "delegation",
    state,
    summary: roleLabel,
    businessOutcome: "unverified",
    ...(record.summary === undefined ? {} : { evidence: record.summary }),
  });
  return [
    activity.headline,
    activity.text,
    `delegationId：${record.delegationId}`,
    ...(record.runId === undefined ? [] : [`runId：${record.runId}`]),
  ].join("\n");
}

export function formatDelegationList(records: MishuDelegationRecord[]): string {
  if (records.length === 0) return "当前没有异步小秘书任务";
  return records.map((item) => `${item.delegationId} · ${item.role} · ${item.state} · ${item.task.slice(0, 72)}`).join("\n");
}

export function buildSecretaryTask(role: MishuSecretaryRole, task: string): string {
  return [
    `You are ${role}, an asynchronous Picode assistant secretary fully managed by Mishu.`,
    "Mishu has already acknowledged dispatch to the user; do not wait for Mishu and do not ask the user questions unless a true blocker requires a decision.",
    "Own the delegated task end-to-end: reason, execute, verify, monitor relevant Herdr Agents, and produce a concise report for Mishu.",
    "Use read-only observation for monitoring unless the delegated task explicitly grants a write scope.",
    "When finished, report outcome, evidence, blockers, and next action in the final response.",
    `Delegated task:\n${task.trim()}`,
  ].join("\n\n");
}

export interface MishuDispatchOptions {
  coordinationId?: string;
  retryOf?: string;
}

export interface MishuDelegationManagerOptions {
  cwd?: string;
  store?: MishuDelegationStateStore;
  routes?: Record<MishuSecretaryRole, MishuRoleRoute>;
  circuitBreakerMs?: number;
  maxPerCoordination?: number;
  maxActive?: number;
  now?: () => number;
}

export const DEFAULT_MAX_PER_COORDINATION = 3;
export const DEFAULT_MAX_ACTIVE = 6;

const DEFAULT_ROUTES: Record<MishuSecretaryRole, MishuRoleRoute> = {
  "secretary-2": { agent: "worker" },
  "secretary-3": { agent: "planner" },
  monitor: { agent: "scout" },
  researcher: { agent: "researcher", skills: ["research"] },
};

export class MishuDelegationManager {
  private readonly records = new Map<string, MishuDelegationRecord>();
  private readonly bridge: MishuDelegationBridge;
  private readonly cwd: string;
  private readonly store?: MishuDelegationStateStore;
  private readonly routes: Record<MishuSecretaryRole, MishuRoleRoute>;
  private readonly circuitBreakerMs: number;
  private readonly maxPerCoordination: number;
  private readonly maxActive: number;
  private readonly now: () => number;
  private unavailableUntil = 0;
  private readonly pendingSpawns = new Set<string>();
  private disposed = false;

  constructor(bridge: MishuDelegationBridge, options: string | MishuDelegationManagerOptions = {}) {
    this.bridge = bridge;
    const resolved = typeof options === "string" ? { cwd: options } : options;
    this.cwd = resolved.cwd ?? process.cwd();
    this.store = resolved.store;
    this.routes = resolved.routes ?? DEFAULT_ROUTES;
    this.circuitBreakerMs = resolved.circuitBreakerMs ?? 60_000;
    this.maxPerCoordination = Math.max(1, Math.floor(resolved.maxPerCoordination ?? DEFAULT_MAX_PER_COORDINATION));
    this.maxActive = Math.max(this.maxPerCoordination, Math.floor(resolved.maxActive ?? DEFAULT_MAX_ACTIVE));
    this.now = resolved.now ?? Date.now;
    for (const record of resolved.store?.load()?.records ?? []) {
      const restored = record.state === "running" || record.state === "dispatching"
        ? { ...record, state: "orphaned" as const, summary: record.summary ?? "Mishu reloaded before this task reached a terminal state" }
        : record;
      this.records.set(restored.delegationId, restored);
    }
    this.persist();
  }

  private persist(): void {
    this.store?.save({ version: 1, records: this.list() });
  }

  async dispatch(role: MishuSecretaryRole, task: string, options: MishuDispatchOptions = {}): Promise<MishuDelegationRecord> {
    if (this.disposed) throw new Error("Mishu delegation manager has been disposed");
    if (this.now() < this.unavailableUntil) throw new Error("pi-subagents RPC bridge is temporarily unavailable; delegation circuit breaker is open");
    const trimmed = task.trim();
    if (trimmed === "") throw new Error("delegated task must not be empty");
    const safeTask = boundedContactText(trimmed, "delegated task");
    const normalizedTask = safeTask.replace(/\s+/gu, " ").toLocaleLowerCase();
    const fingerprint = createHash("sha256").update(`${role}\0${this.cwd}\0${normalizedTask}`).digest("hex").slice(0, 24);
    const coordinationId = options.coordinationId?.trim() || "default";
    const active = this.list().filter((record) => record.state === "dispatching" || record.state === "running");
    if (active.some((record) => record.fingerprint === fingerprint)) {
      throw new Error("duplicate active delegation already exists for this role, task, and working directory");
    }
    if (active.filter((record) => record.coordinationId === coordinationId).length >= this.maxPerCoordination) {
      throw new Error(`coordination delegation limit reached (${this.maxPerCoordination}) for ${coordinationId}`);
    }
    if (active.length >= this.maxActive) {
      throw new Error(`active delegation limit reached (${this.maxActive})`);
    }
    const delegationId = `mishu-delegation:${this.now().toString(36)}:${this.records.size + 1}`;
    const record: MishuDelegationRecord = {
      delegationId,
      role,
      task: safeTask,
      coordinationId,
      fingerprint,
      ...(options.retryOf === undefined ? {} : { retryOf: options.retryOf }),
      state: "dispatching",
      dispatchedAt: new Date(this.now()).toISOString(),
    };
    this.records.set(delegationId, record);
    this.pendingSpawns.add(delegationId);
    this.persist();
    try {
      const route = this.routes[role];
      const launched = await this.bridge.spawn({
        agent: route.agent,
        task: buildSecretaryTask(role, safeTask),
        async: true,
        clarify: false,
        context: "fresh",
        notifyChannels: ["event", "async", "intercom"],
        cwd: this.cwd,
        ...(route.model === undefined ? {} : { model: route.model }),
        ...(route.skills === undefined ? {} : { skill: route.skills }),
      });
      if (this.disposed) throw new Error("Mishu delegation dispatch cancelled because the manager was disposed");
      const current = this.records.get(delegationId);
      if (current?.state === "stopped") {
        await this.bridge.stop(launched.runId).catch(() => undefined);
        const stopped = { ...current, runId: launched.runId };
        this.records.set(delegationId, stopped);
        this.persist();
        return stopped;
      }
      const running = { ...record, runId: launched.runId, state: "running" as const };
      this.records.set(delegationId, running);
      this.persist();
      return running;
    } catch (error) {
      const summary = error instanceof Error ? error.message : String(error);
      if (/bridge is unavailable|RPC bridge is unavailable/iu.test(summary)) this.unavailableUntil = this.now() + this.circuitBreakerMs;
      if (!this.disposed) {
        const current = this.records.get(delegationId);
        if (current?.state !== "stopped") this.records.set(delegationId, { ...record, state: "failed", completedAt: new Date(this.now()).toISOString(), summary });
        this.persist();
      }
      throw error;
    } finally {
      this.pendingSpawns.delete(delegationId);
    }
  }

  onAsyncComplete(raw: unknown): MishuDelegationRecord | undefined {
    const event = raw as MishuAsyncCompleteEvent;
    if (typeof event.runId !== "string") return undefined;
    const entry = [...this.records.entries()].find(([, record]) => record.runId === event.runId);
    if (entry === undefined) return undefined;
    const [delegationId, record] = entry;
    if (["completed", "failed", "stopped"].includes(record.state)) return undefined;
    const terminal = event.status === "completed" ? "completed" : event.status === "stopped" || event.status === "cancelled" ? "stopped" : "failed";
    const summary = resultText(event);
    const updated: MishuDelegationRecord = { ...record, state: terminal, completedAt: new Date(this.now()).toISOString(), ...(summary === undefined ? {} : { summary }) };
    this.records.set(delegationId, updated);
    this.persist();
    return updated;
  }

  pendingNotifications(): MishuDelegationRecord[] {
    return this.list().filter((record) => ["completed", "failed", "stopped", "orphaned"].includes(record.state) && record.notificationDelivered !== true);
  }

  markNotificationDelivered(delegationId: string): void {
    const record = this.records.get(delegationId);
    if (record === undefined || record.notificationDelivered) return;
    this.records.set(delegationId, { ...record, notificationDelivered: true });
    this.persist();
  }

  get(delegationId: string): MishuDelegationRecord | undefined { return this.records.get(delegationId); }

  async retry(delegationId: string): Promise<MishuDelegationRecord> {
    const record = this.records.get(delegationId);
    if (record === undefined) throw new Error(`delegation ${delegationId} was not found`);
    if (record.state === "running" || record.state === "dispatching") throw new Error(`delegation ${delegationId} is still active and cannot be retried`);
    return this.dispatch(record.role, record.task, {
      ...(record.coordinationId === undefined ? {} : { coordinationId: record.coordinationId }),
      retryOf: record.delegationId,
    });
  }

  async steer(delegationId: string, message: string): Promise<MishuDelegationRecord> {
    const record = this.records.get(delegationId);
    if (record?.runId === undefined || record.state !== "running") throw new Error(`delegation ${delegationId} is not running`);
    if (this.bridge.steer === undefined) throw new Error("pi-subagents RPC steer is unavailable");
    await this.bridge.steer(record.runId, boundedContactText(message, "delegation steer message"));
    return record;
  }

  async stop(delegationId: string): Promise<MishuDelegationRecord> {
    if (this.disposed) throw new Error("Mishu delegation manager has been disposed");
    const record = this.records.get(delegationId);
    if (record === undefined) throw new Error(`delegation ${delegationId} was not found`);
    if (record.runId !== undefined && record.state === "running") await this.bridge.stop(record.runId);
    const stopped = { ...record, state: "stopped" as const, completedAt: new Date(this.now()).toISOString() };
    this.records.set(delegationId, stopped);
    this.persist();
    return stopped;
  }

  clear(delegationId?: string): number {
    if (delegationId !== undefined) {
      const record = this.records.get(delegationId);
      if (record === undefined) return 0;
      if (record.state === "running" || record.state === "dispatching" || this.pendingSpawns.has(delegationId)) throw new Error(`active delegation ${delegationId} cannot be cleared; stop it first and wait for dispatch to settle`);
      this.records.delete(delegationId);
      this.persist();
      return 1;
    }
    let removed = 0;
    for (const [id, record] of this.records) {
      if (record.state !== "running" && record.state !== "dispatching" && !this.pendingSpawns.has(id)) { this.records.delete(id); removed += 1; }
    }
    this.persist();
    return removed;
  }

  list(): MishuDelegationRecord[] { return [...this.records.values()]; }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.bridge.dispose();
    this.persist();
  }
}

interface SubagentEvents { on(event: string, handler: (value: unknown) => void): (() => void) | void; emit(event: string, value: unknown): void; }
interface RpcReply { success: boolean; data?: unknown; error?: { message?: string }; }
export interface RpcTimerApi { setTimeout(handler: () => void, delayMs: number): ReturnType<typeof setTimeout>; clearTimeout(handle: ReturnType<typeof setTimeout>): void; }

export function createMishuDelegationBridge(events: SubagentEvents, timeoutMs = RPC_TIMEOUT_MS, timers: RpcTimerApi = { setTimeout, clearTimeout }): MishuDelegationBridge {
  const pending = new Map<string, (error: Error) => void>();
  let disposed = false;
  const request = async (method: "spawn" | "stop" | "steer", params: Record<string, unknown>): Promise<unknown> => {
    if (disposed) throw new Error("pi-subagents RPC request cancelled because the bridge is disposed");
    const requestId = randomUUID();
    const replyEvent = `${REPLY_PREFIX}${requestId}`;
    return await new Promise<unknown>((resolve, reject) => {
      let settled = false;
      let unsubscribe: (() => void) | undefined;
      const timer = timers.setTimeout(() => finish(() => reject(new Error("pi-subagents RPC bridge is unavailable in this session"))), timeoutMs);
      const finish = (settle: () => void): void => { if (settled) return; settled = true; timers.clearTimeout(timer); unsubscribe?.(); pending.delete(requestId); settle(); };
      const cancel = (error: Error): void => { finish(() => reject(error)); };
      try {
        unsubscribe = events.on(replyEvent, (raw) => finish(() => { const reply = raw as RpcReply; reply.success ? resolve(reply.data) : reject(new Error(reply.error?.message ?? `pi-subagents RPC ${method} failed`)); })) as (() => void) | undefined;
        pending.set(requestId, cancel);
        if (disposed) return cancel(new Error("pi-subagents RPC request cancelled because the bridge is disposed"));
        events.emit(REQUEST_EVENT, { version: 1, requestId, method, params, source: { extension: "picode-mishu-delegation" } });
      } catch (error) { finish(() => reject(error)); }
    });
  };
  return {
    async spawn(input) { const data = await request("spawn", input as unknown as Record<string, unknown>); const runId = runIdFromData(data); if (runId === undefined) throw new Error("pi-subagents spawn did not return an async run id"); return { runId }; },
    async stop(runId) { await request("stop", { id: runId }); },
    async steer(runId, message) { await request("steer", { id: runId, message }); },
    dispose() { if (disposed) return; disposed = true; const error = new Error("pi-subagents RPC request cancelled because the bridge is disposed"); for (const cancel of [...pending.values()]) cancel(error); },
  };
}

export const MISHU_DELEGATION_PARAMETERS = Type.Object({
  action: StringEnum(["dispatch", "status", "list", "inspect", "retry", "steer", "stop", "clear"] as const),
  role: Type.Optional(StringEnum(["secretary-2", "secretary-3", "monitor", "researcher"] as const)),
  task: Type.Optional(Type.String({ maxLength: DEFAULT_AGENT_HANDOFF_MAX_CHARS })),
  coordinationId: Type.Optional(Type.String({ description: "Stable ID shared by parallel helpers for one user task; at most three may be active." })),
  delegationId: Type.Optional(Type.String()),
  message: Type.Optional(Type.String({ maxLength: DEFAULT_AGENT_HANDOFF_MAX_CHARS })),
  authorizationRef: Type.Optional(Type.String({ description: "Authorization Evidence required by the local role policy for dispatch, retry, steer, and stop." })),
});

type MishuDelegationToolDetails = MishuDelegationRecord | { records: MishuDelegationRecord[] } | { removed: number };
export interface MishuDelegationRuntime { dispatch(role: MishuSecretaryRole, task: string, options?: MishuDispatchOptions): Promise<MishuDelegationRecord>; dispose(): void; }

export function registerMishuDelegation(pi: ExtensionAPI, options: { onComplete?: (record: MishuDelegationRecord) => Promise<void>; manager?: MishuDelegationManager } = {}): MishuDelegationRuntime {
  const manager = options.manager ?? new MishuDelegationManager(createMishuDelegationBridge(pi.events));
  if (options.onComplete !== undefined) {
    for (const pending of manager.pendingNotifications()) {
      void options.onComplete(pending).then(() => manager.markNotificationDelivered(pending.delegationId)).catch(() => undefined);
    }
  }
  const unsubscribe = pi.events.on(SUBAGENT_ASYNC_COMPLETE_EVENT, (raw) => {
    const completed = manager.onAsyncComplete(raw);
    if (completed === undefined || completed.notificationDelivered) return;
    const notification = options.onComplete?.(completed);
    if (notification !== undefined) void notification.then(() => manager.markNotificationDelivered(completed.delegationId)).catch(() => undefined);
  });
  pi.registerTool<typeof MISHU_DELEGATION_PARAMETERS, MishuDelegationToolDetails>({
    name: "mishu_delegate", label: "Mishu Async Delegate", description: "Dispatch and manage asynchronous Mishu secretary tasks.",
    promptSnippet: "异步派发、检查、重试、引导或停止 Mishu 小秘书任务",
    promptGuidelines: ["Use dispatch with role, task, one shared coordinationId, and explicit authorizationRef for helpers serving the same user task.", "At most three helpers may share a coordinationId and at most six may be active globally.", "Use inspect/retry/steer/stop with delegationId and Authorization Evidence.", "Use clear only for terminal history."],
    parameters: MISHU_DELEGATION_PARAMETERS,
    async execute(_toolCallId, params) {
      if (params.action === "dispatch") { if (params.role === undefined || params.task === undefined) throw new Error("dispatch requires role and task"); const item = await manager.dispatch(params.role, params.task, params.coordinationId === undefined ? {} : { coordinationId: params.coordinationId }); return { content: [{ type: "text", text: `已派发 ${item.delegationId}\nrunId=${item.runId}` }], details: item }; }
      if (params.action === "inspect") { if (params.delegationId === undefined) throw new Error("inspect requires delegationId"); const item = manager.get(params.delegationId); if (item === undefined) throw new Error("delegation not found"); return { content: [{ type: "text", text: formatDelegationList([item]) }], details: item }; }
      if (params.action === "retry") { if (params.delegationId === undefined) throw new Error("retry requires delegationId"); const item = await manager.retry(params.delegationId); return { content: [{ type: "text", text: `已重试 ${item.delegationId}` }], details: item }; }
      if (params.action === "steer") { if (params.delegationId === undefined || params.message === undefined) throw new Error("steer requires delegationId and message"); const item = await manager.steer(params.delegationId, params.message); return { content: [{ type: "text", text: `已向 ${item.delegationId} 发送引导` }], details: item }; }
      if (params.action === "stop") { if (params.delegationId === undefined) throw new Error("stop requires delegationId"); const item = await manager.stop(params.delegationId); return { content: [{ type: "text", text: `已停止 ${item.delegationId}` }], details: item }; }
      if (params.action === "clear") { const removed = manager.clear(params.delegationId); return { content: [{ type: "text", text: `已清理 ${removed} 条记录` }], details: { removed } }; }
      const records = manager.list(); return { content: [{ type: "text", text: formatDelegationList(records) }], details: { records } };
    },
  });
  return { dispatch: (role, task, dispatchOptions) => manager.dispatch(role, task, dispatchOptions), dispose: () => { unsubscribe?.(); manager.dispose(); } };
}
