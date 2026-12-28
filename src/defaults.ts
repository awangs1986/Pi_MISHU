import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import {
  ApprovalRouter,
  formatApprovalNotification,
  registerApprovalResponseTool,
  type ApprovalRequest,
} from "./approval-router.ts";
import {
  createMishuDelegationBridge,
  formatDelegationReport,
  MishuDelegationManager,
  type MishuDelegationRecord,
  type MishuSecretaryRole,
} from "./mishu-delegation.ts";
import {
  DEFAULT_WATCHDOG_POLL_MS,
  DEFAULT_WATCHDOG_THRESHOLD_MS,
  formatHerdrAgentTaskReport,
  formatWatchdogAlert,
  HerdrAssignmentTracker,
  HerdrWatchdogManager,
  inferApprovalDetails,
  isApprovalPrompt,
  respondToHerdrApproval,
  watchdogOutputFingerprint,
  type HerdrAgentTaskReport,
  type HerdrCoordinationStateStore,
  type HerdrCoordinationStateV1,
  type WatchdogAlert,
  type WatchdogTimerApi,
} from "./herdr-watchdog.ts";
import { HerdrSupervisor, herdrSupervisorAvailable, type HerdrCommandRunner } from "./herdr-supervisor.ts";
import { isMishuMasterWorkspace } from "./mishu-routing.ts";
import type { MishuIdentityIntegration, MishuPluginDependencies, MishuSessionContext, MishuToolResult, MishuWeChatIntegration } from "./plugin.ts";
import { resolveMishuConfig, type MishuConfigInput, type MishuNotificationMode } from "./config.ts";
import type { MishuDelegationStateStore, MishuPersistentStateV1 } from "./mishu-delegation.ts";
import { ContinuityManager } from "./continuity.ts";
import { AgentRecoveryManager } from "./recovery.ts";
import { HerdrCliRecoveryAdapter } from "./herdr-recovery-adapter.ts";
import { FileAgentMessageBus, FileHandoffArtifactStore } from "./message-bus.ts";
import { MishuContinuityCoordinator, type ContinuityTimerApi } from "./continuity-integration.ts";
import { createLazyPicodeWeChatTransport, PicodeWeChatAdapter, type PicodeWeChatInbound, type PicodeWeChatRuntime } from "./picode-wechat-adapter.ts";
import { createDefaultPicodeWeChatRuntime } from "./picode-wechat-runtime.ts";
import { createHerdrAgentIdentityIntegration } from "./herdr-agent-identity-integration.ts";
import { WeChatAuthResilience } from "./wechat-auth-resilience.ts";
import { FileWeChatResidencyStateStore, WeChatResidencyManager } from "./wechat-residency-manager.ts";
import { FileWeChatMessageStore, createWeChatRoutingGateway, type WeChatPrimaryEscalator, type WeChatSecretaryProcessor } from "./wechat-routing-gateway.ts";
import { WeChatResidencyEntrypoint } from "./wechat-residency-entry.ts";

const MISHU_STATE_ENTRY = "mishu-state-v1";
const MISHU_HERDR_COORDINATION_ENTRY = "mishu-herdr-coordination-v1";
const ROLES = new Set<MishuSecretaryRole>(["secretary-2", "secretary-3", "monitor", "researcher"]);

export interface DefaultMishuOptions {
  env?: NodeJS.ProcessEnv;
  cwd?: string;
  config?: MishuConfigInput;
  watchdog?: {
    thresholdMs?: number;
    pollMs?: number;
    timers?: WatchdogTimerApi;
    onAlert?: (alert: WatchdogAlert) => void | Promise<void>;
    onSettled?: (report: HerdrAgentTaskReport) => void | Promise<void>;
  };
  assignmentTracker?: HerdrAssignmentTracker;
  /** Tests and minimal embeddings may provide a different identity Adapter; production defaults remain strict. */
  identity?: MishuIdentityIntegration | false;
  onDelegationComplete?: (record: MishuDelegationRecord) => void | Promise<void>;
  notifyApproval?: (request: ApprovalRequest) => void | Promise<void>;
  continuity?: {
    periodic?: boolean;
    timers?: ContinuityTimerApi;
  };
  /** Production defaults are lazy; tests may inject all live seams. */
  wechat?: {
    createRuntime?: (config: ReturnType<typeof resolveMishuConfig>) => PicodeWeChatRuntime | Promise<PicodeWeChatRuntime>;
    secretary?: WeChatSecretaryProcessor;
    primary?: WeChatPrimaryEscalator;
    timers?: ConstructorParameters<typeof WeChatResidencyEntrypoint>[0]["timers"];
  };
}

function record(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

function role(value: unknown): MishuSecretaryRole | undefined {
  return typeof value === "string" && ROLES.has(value as MishuSecretaryRole)
    ? value as MishuSecretaryRole
    : undefined;
}

function result(text: string, details: unknown): MishuToolResult {
  return { content: [{ type: "text", text }], details };
}

function positiveNumber(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

/**
 * Build the package's self-contained P0 adapters around Pi's public extension
 * API. No Picode host patch is required: delegation uses the pi-subagents event
 * RPC bridge, watchdog observation uses the Herdr CLI, and approvals remain
 * fail-closed through an in-memory coordinator.
 */
export function createDefaultMishuDependencies(
  pi: ExtensionAPI,
  options: DefaultMishuOptions = {},
): MishuPluginDependencies {
  const env = options.env ?? process.env;
  const config = resolveMishuConfig(options.config, env);
  env["PICODE_MISHU_WORKSPACE_ID"] = config.masterWorkspaceId;
  let delegation: MishuDelegationManager | undefined;
  let approval: ApprovalRouter | undefined;
  const approvalByPane = new Map<string, string>();

  const notify = (mode: MishuNotificationMode, customType: string, content: string, details: unknown): void => {
    if (mode === "silent") {
      const appendEntry = (pi as ExtensionAPI & { appendEntry?(customType: string, data?: unknown): void }).appendEntry;
      if (appendEntry !== undefined) {
        try { appendEntry.call(pi, customType, details); return; } catch { /* loader-only tests may not initialize runtime actions */ }
      }
      pi.sendMessage({ customType, content, display: true, details }, { triggerTurn: false });
      return;
    }
    pi.sendMessage({ customType, content, display: true, details }, {
      triggerTurn: mode === "immediate",
      ...(mode === "next-turn" ? { deliverAs: "nextTurn" as const } : {}),
    });
  };

  const recoveryAdapter = new HerdrCliRecoveryAdapter({
    async run(args) {
      const execution = await pi.exec("herdr", [...args], { timeout: 30_000 });
      return { stdout: execution.stdout, stderr: execution.stderr, code: execution.code };
    },
  });
  const recovery = new AgentRecoveryManager(recoveryAdapter, { stateDir: config.continuity.stateDir });
  const continuityEnabled = options.continuity?.periodic ?? (herdrSupervisorAvailable(env) && isMishuMasterWorkspace(env));
  const continuity = new MishuContinuityCoordinator({
    continuity: new ContinuityManager({ stateDir: config.continuity.stateDir, keep: config.continuity.handoffRetention }),
    recovery,
    messages: new FileAgentMessageBus({ stateDir: config.continuity.stateDir, maxBodyChars: config.messages.maxBodyChars }),
    artifacts: new FileHandoffArtifactStore({ stateDir: config.continuity.stateDir }),
    paneId: env["HERDR_PANE_ID"]?.trim() || `${config.masterWorkspaceId}:p1`,
    periodic: continuityEnabled,
    handoffIntervalMs: config.continuity.handoffIntervalMs,
    snapshotIntervalMs: config.continuity.snapshotIntervalMs,
    ...(options.continuity?.timers === undefined ? {} : { timers: options.continuity.timers }),
  });

  const customEntryStore = <T>(customType: string, ctx?: MishuSessionContext): { load(): T | undefined; save(state: T): void } => ({
    load() {
      const entries = ctx?.sessionManager?.getBranch?.() ?? ctx?.sessionManager?.getEntries?.() ?? [];
      for (const raw of [...entries].reverse()) {
        const entry = raw as { type?: string; customType?: string; data?: unknown };
        if (entry.type === "custom" && entry.customType === customType) return entry.data as T;
      }
      return undefined;
    },
    save(state) {
      const appendEntry = (pi as ExtensionAPI & { appendEntry?(entryType: string, data?: unknown): void }).appendEntry;
      try { appendEntry?.call(pi, customType, state); } catch { /* ephemeral/loader-only session: persistence unavailable */ }
    },
  });

  const stateStore = (ctx?: MishuSessionContext): MishuDelegationStateStore => customEntryStore<MishuPersistentStateV1>(MISHU_STATE_ENTRY, ctx);
  const coordinationStore = (ctx?: MishuSessionContext): HerdrCoordinationStateStore => customEntryStore<HerdrCoordinationStateV1>(MISHU_HERDR_COORDINATION_ENTRY, ctx);

  let activeWeChatGateway: ReturnType<typeof createWeChatRoutingGateway> | undefined;
  let activeWeChatAdapter: PicodeWeChatAdapter | undefined;
  let activeWeChatManager: WeChatResidencyManager | undefined;
  const pendingWeChatReplies: string[] = [];
  const assistantText = (messages: unknown): string | undefined => {
    if (!Array.isArray(messages)) return undefined;
    for (const raw of [...messages].reverse()) {
      const message = raw as { role?: string; content?: unknown };
      if (message.role !== "assistant") continue;
      if (typeof message.content === "string") return message.content.trim() || undefined;
      if (Array.isArray(message.content)) {
        const text = message.content.map((part) => typeof part === "object" && part !== null && (part as { type?: string }).type === "text" ? String((part as { text?: unknown }).text ?? "") : "").join("").trim();
        if (text !== "") return text;
      }
    }
    return undefined;
  };
  const targetWeChatWorkspace = env["HERDR_WORKSPACE_ID"] === config.wechat.workspaceId
    && (env["HERDR_PANE_ID"] === undefined || env["HERDR_PANE_ID"] === config.wechat.paneId);
  if (config.wechat.enabled && targetWeChatWorkspace && options.wechat?.secretary === undefined) {
    pi.on("agent_end", async (event) => {
      const messageId = pendingWeChatReplies.shift();
      if (messageId === undefined || activeWeChatGateway === undefined) return;
      const text = assistantText((event as { messages?: unknown }).messages);
      if (text === undefined) { pendingWeChatReplies.unshift(messageId); return; }
      await activeWeChatGateway.complete(messageId, text);
    });
  }
  const wechat: MishuWeChatIntegration | undefined = config.wechat.enabled && targetWeChatWorkspace
    ? {
      status: async () => {
        if (activeWeChatManager === undefined) return "WeChat residency is enabled but not running";
        const status = await activeWeChatManager.status();
        return `WeChat residency ${status.state} · Poll Authority ${status.pollAuthorityId} · lease ${status.leaseOwnerId ?? "none"} · Chat ${status.chatSessionId}`;
      },
      sendReady: async () => {
        if (activeWeChatAdapter === undefined) throw new Error("WeChat residency is not running");
        const accepted = await activeWeChatAdapter.sendText({ clientId: "mishu-wechat-residency-ready-v1", text: "微信秘书已接手，主秘书不再值守微信。" });
        return `iLink Acceptance ${accepted.clientId}`;
      },
      install: async () => {
        const secretary = options.wechat?.secretary ?? {
          async quickReply() { return undefined; },
          async process(input) {
            const sendUserMessage = (pi as ExtensionAPI & { sendUserMessage?(content: string, options?: { deliverAs?: "steer" | "followUp" }): void }).sendUserMessage;
            if (sendUserMessage === undefined) throw new Error("WeChat Secretary Chat cannot accept user messages in this Pi runtime");
            pendingWeChatReplies.push(input.messageId);
            sendUserMessage.call(pi, input.text, { deliverAs: "followUp" });
            return { taskId: input.messageId };
          },
        } satisfies WeChatSecretaryProcessor;
        const primary = options.wechat?.primary ?? { async escalate(input) {
          notify("next-turn", "mishu-wechat-escalation", input.text, input);
        } } satisfies WeChatPrimaryEscalator;
        const runtime = await (options.wechat?.createRuntime?.(config) ?? createDefaultPicodeWeChatRuntime(config));
        const ownerSenderAliases = await runtime.ownerSenderAliases?.() ?? [];
        const transport = createLazyPicodeWeChatTransport(() => runtime);
        const adapter = new PicodeWeChatAdapter(transport, { ownerId: config.wechat.pollAuthorityId });
        activeWeChatAdapter = adapter;
        const gateway = createWeChatRoutingGateway(config, {
          store: new FileWeChatMessageStore(config.continuity.stateDir),
          transport: { sendText: (input) => adapter.sendText(input) },
          secretary,
          primary,
          quickReplyWindowMs: 1_500,
          ownerSenderAliases,
        });
        activeWeChatGateway = gateway;
        transport.setInboundHandler?.(async (message: PicodeWeChatInbound) => { await gateway.receive(message); });
        const auth = new WeChatAuthResilience({ probe: async () => ({ kind: await adapter.probeAuthentication() }) });
        const manager = new WeChatResidencyManager({
          async start() { await adapter.startTransport(); await gateway.recoverPendingOutbox(); },
          async stop() { await adapter.stopTransport(); },
          async status() {
            const status = await adapter.status();
            let decision = auth.status();
            if (status.state === "auth_expired" && decision.state !== "auth_suspected" && decision.state !== "auth_expired") decision = await auth.observe({ kind: "auth-expired", detail: status.lastError ?? "-14" });
            if (decision.state === "auth_suspected") decision = await auth.confirm();
            if (status.state === "degraded" && decision.state === "polling") decision = await auth.observe({ kind: "network", detail: status.lastError ?? "recoverable iLink error" });
            if (status.state === "polling" && decision.state === "degraded") decision = auth.restoreKnownGood();
            return { state: decision.state, ...(status.leaseOwnerId === undefined ? {} : { leaseOwnerId: status.leaseOwnerId }), ...(status.lastPollAt === undefined ? {} : { lastHealthyAt: status.lastPollAt }) };
          },
        }, {
          pollAuthorityId: config.wechat.pollAuthorityId,
          chatSessionId: config.wechat.chatSessionId,
          store: new FileWeChatResidencyStateStore(config.continuity.stateDir),
        });
        activeWeChatManager = manager;
        const entrypoint = new WeChatResidencyEntrypoint({ manager, ...(options.wechat?.timers === undefined ? {} : { timers: options.wechat.timers }) });
        await entrypoint.start();
        return async () => { activeWeChatGateway = undefined; activeWeChatAdapter = undefined; activeWeChatManager = undefined; pendingWeChatReplies.length = 0; await entrypoint.stop(); };
      },
    }
    : undefined;

  const identity = options.identity === false ? undefined : options.identity ?? createHerdrAgentIdentityIntegration(config, { env });
  return {
    ...(identity === undefined ? {} : { identity }),
    ...(options.assignmentTracker === undefined ? {} : { activities: { status: () => ({ activeAssignments: options.assignmentTracker!.list().length, pendingNotifications: options.assignmentTracker!.pendingNotifications().length }) } }),
    continuity,
    ...(wechat === undefined ? {} : { wechat }),
    delegation: {
      install(ctx) {
        options.assignmentTracker?.attachStore(coordinationStore(ctx));
        const manager = new MishuDelegationManager(
          createMishuDelegationBridge(pi.events, config.delegation.rpcTimeoutMs),
          {
            cwd: options.cwd ?? ctx?.cwd ?? process.cwd(),
            store: stateStore(ctx),
            routes: config.delegation.roles,
            circuitBreakerMs: config.delegation.circuitBreakerMs,
            maxPerCoordination: config.delegation.maxPerCoordination,
            maxActive: config.delegation.maxActive,
          },
        );
        delegation = manager;
        for (const pending of manager.pendingNotifications()) {
          try {
            notify(config.notifications.delegationComplete, "mishu-delegation-report", formatDelegationReport(pending), pending);
            manager.markNotificationDelivered(pending.delegationId);
          } catch {
            // The durable notification flag remains pending for a later reload.
          }
        }
        const unsubscribe = pi.events.on("subagent:async-complete", (raw) => {
          const completed = manager.onAsyncComplete(raw);
          if (completed === undefined) return;
          const notified = options.onDelegationComplete?.(completed);
          if (notified !== undefined) void Promise.resolve(notified).catch(() => undefined);
          try {
            notify(config.notifications.delegationComplete, "mishu-delegation-report", formatDelegationReport(completed), completed);
            manager.markNotificationDelivered(completed.delegationId);
          } catch {
            // The persisted undelivered flag allows a later inspection/retry.
          }
        });
        return () => {
          unsubscribe();
          manager.dispose();
          if (delegation === manager) delegation = undefined;
        };
      },
      status() {
        const records = delegation?.list() ?? [];
        return {
          total: records.length,
          running: records.filter((item) => item.state === "running" || item.state === "dispatching").length,
          maxPerCoordination: config.delegation.maxPerCoordination,
          maxActive: config.delegation.maxActive,
        };
      },
      async dispatch(input) {
        const manager = delegation;
        if (manager === undefined) throw new Error("Mishu delegation adapter is not installed");
        const params = record(input);
        const action = typeof params?.action === "string" ? params.action : "dispatch";
        if (action === "status" || action === "list") {
          const records = manager.list();
          return result(records.length === 0 ? "当前没有异步小秘书任务" : records.map((item) => `${item.delegationId} · ${item.role} · ${item.state} · ${item.task.slice(0, 72)}`).join("\n"), { records });
        }
        if (action === "inspect") {
          if (typeof params?.delegationId !== "string") throw new Error("mishu_delegate inspect requires delegationId");
          const inspected = manager.get(params.delegationId);
          if (inspected === undefined) throw new Error(`delegation ${params.delegationId} was not found`);
          return result(`${inspected.delegationId} · ${inspected.state}\n${inspected.summary ?? inspected.task}`, inspected);
        }
        if (action === "stop") {
          if (typeof params?.delegationId !== "string") throw new Error("mishu_delegate stop requires delegationId");
          const stopped = await manager.stop(params.delegationId);
          return result(`已停止 ${stopped.delegationId}`, stopped);
        }
        if (action === "retry") {
          if (typeof params?.delegationId !== "string") throw new Error("mishu_delegate retry requires delegationId");
          const retried = await manager.retry(params.delegationId);
          return result(`已重试 ${retried.delegationId}`, retried);
        }
        if (action === "steer") {
          if (typeof params?.delegationId !== "string" || typeof params?.message !== "string") throw new Error("mishu_delegate steer requires delegationId and message");
          const steered = await manager.steer(params.delegationId, params.message);
          return result(`已向 ${steered.delegationId} 发送引导`, steered);
        }
        if (action === "clear") {
          const removed = manager.clear(typeof params?.delegationId === "string" ? params.delegationId : undefined);
          return result(`已清理 ${removed} 条记录`, { removed });
        }
        if (action !== "dispatch") throw new Error(`unsupported mishu_delegate action: ${action}`);
        const selectedRole = role(params?.role);
        if (selectedRole === undefined || typeof params?.task !== "string") {
          throw new Error("mishu_delegate dispatch requires role and task");
        }
        const dispatched = await manager.dispatch(selectedRole, params.task, {
          ...(typeof params.coordinationId === "string" ? { coordinationId: params.coordinationId } : {}),
        });
        return result(
          `已派发给${dispatched.role}，主秘书无需等待。delegationId=${dispatched.delegationId}\nrunId=${dispatched.runId}`,
          dispatched,
        );
      },
    },
    approval: {
      status() { return { pending: approval?.list().length ?? 0, history: approval?.history().length ?? 0 }; },
      install() {
        if (!isMishuMasterWorkspace(env)) return;
        const router = new ApprovalRouter({
          ttlMs: config.approval.ttlMs,
          notify(request) {
            try {
              notify(config.notifications.approvalRequired, "approval-required", formatApprovalNotification(request), request);
            } catch {
              // Pending approvals stay fail-closed when notification fails.
            }
            const remote = options.notifyApproval?.(request);
            if (remote !== undefined) void Promise.resolve(remote).catch(() => undefined);
          },
        });
        approval = router;
        registerApprovalResponseTool(pi, router);
        return () => {
          router.dispose();
          approvalByPane.clear();
          if (approval === router) approval = undefined;
        };
      },
    },
    watchdog: {
      async start(ctx) {
        if (
          !herdrSupervisorAvailable(env)
          || !isMishuMasterWorkspace(env)
          || !config.watchdog.enabled
        ) return;

        const tracker = options.assignmentTracker;

        const runner: HerdrCommandRunner = {
          async run(args, runOptions) {
            const execution = await pi.exec("herdr", [...args], {
              timeout: runOptions.timeoutMs,
              ...(runOptions.signal === undefined ? {} : { signal: runOptions.signal }),
            });
            return { stdout: execution.stdout, stderr: execution.stderr, code: execution.code };
          },
        };
        const supervisor = new HerdrSupervisor(runner, env["HERDR_PANE_ID"]);
        const reader = {
          list: (signal?: AbortSignal) => supervisor.list(signal),
          readOutput: async (target: { paneId: string }, signal?: AbortSignal) => {
            const screen = await runner.run(["agent", "read", target.paneId, "--source", "screen", "--lines", "32"], { signal, timeoutMs: 15_000 });
            if (screen.code === 0 && screen.stdout.trim() !== "") return screen.stdout;
            const recent = await runner.run(["agent", "read", target.paneId, "--source", "recent-unwrapped", "--lines", "32"], { signal, timeoutMs: 15_000 });
            return recent.code === 0 ? recent.stdout : recent.stderr;
          },
          readProcessState: async (target: { paneId: string }, signal?: AbortSignal) => {
            const processState = await runner.run(["agent", "read", target.paneId, "--source", "process", "--lines", "12"], { signal, timeoutMs: 10_000 });
            return processState.code === 0 ? processState.stdout.trim() || undefined : undefined;
          },
        };
        if (tracker !== undefined) {
          try {
            const live = await reader.list();
            tracker.reconcileLivePanes(new Set(live.map((item) => item.pane_id)));
          } catch {
            // Manager startup owns the authoritative failure and cleanup path.
          }
          for (const pending of tracker.pendingNotifications()) {
            try {
              notify("immediate", "mishu-herdr-task-report", formatHerdrAgentTaskReport(pending.report), pending.report);
              tracker.markNotificationDelivered(pending.notificationId);
              await Promise.resolve(options.watchdog?.onSettled?.(pending.report)).catch(() => undefined);
            } catch {
              // Keep the durable Outbox entry pending when local delivery fails.
            }
          }
        }

        const manager = new HerdrWatchdogManager(reader, async (alert) => {
          notify("immediate", "mishu-watchdog-alert", formatWatchdogAlert(alert), alert);
          await options.watchdog?.onAlert?.(alert);
        }, {
          thresholdMs: options.watchdog?.thresholdMs ?? config.watchdog.workingThresholdMs,
          pollMs: options.watchdog?.pollMs ?? config.watchdog.pollMs,
          ...(options.watchdog?.timers === undefined ? {} : { timers: options.watchdog.timers }),
          ...(options.assignmentTracker === undefined ? {} : { assignments: options.assignmentTracker }),
          ...(continuityEnabled ? { onSnapshot: async () => { await recovery.capture().catch(() => undefined); } } : {}),
          onSettled: async (report) => {
            notify("immediate", "mishu-herdr-task-report", formatHerdrAgentTaskReport(report), report);
            await Promise.resolve(options.watchdog?.onSettled?.(report)).catch(() => undefined);
          },
          onBlocked: ({ target, output, promptIdentity, outputFingerprint }) => {
            const router = approval;
            if (router === undefined || approvalByPane.has(target.paneId)) return;
            const details = inferApprovalDetails(output);
            let requestId: string | undefined;
            const pending = router.open({
              source: "herdr",
              paneId: target.paneId,
              workspaceLabel: target.workspaceLabel,
              agent: target.agent,
              operation: details.operation ?? "Herdr Agent 正在等待权限审批",
              ...(details.command === undefined ? {} : { command: details.command }),
              reason: details.reason ?? "Watchdog 检测到明确的交互式审批提示",
              evidence: output,
            }, undefined, {
              onResponse: async (action, approvalRequest, signal) => {
                const reports = await reader.list(signal);
                const report = reports.find((candidate) => candidate.pane_id === target.paneId);
                const currentOutput = report?.agent_status === "blocked"
                  ? await reader.readOutput(target, signal)
                  : undefined;
                const currentFingerprint = currentOutput === undefined
                  ? undefined
                  : watchdogOutputFingerprint(currentOutput);
                if (
                  requestId === undefined
                  || approvalByPane.get(target.paneId) !== requestId
                  || report?.agent_status !== "blocked"
                  || currentOutput === undefined
                  || !isApprovalPrompt(currentOutput)
                  || currentFingerprint !== outputFingerprint
                ) {
                  throw new Error(`Herdr approval prompt is stale or no longer current: ${promptIdentity}`);
                }
                if (approvalRequest.expiresAt !== undefined && Date.now() >= Date.parse(approvalRequest.expiresAt)) {
                  throw new Error(`Herdr approval expired before terminal input: ${approvalRequest.requestId}`);
                }
                await respondToHerdrApproval(runner, target, action, signal);
              },
            });
            requestId = pending.request.requestId;
            approvalByPane.set(target.paneId, requestId);
            void pending.promise.finally(() => {
              if (approvalByPane.get(target.paneId) === pending.request.requestId) approvalByPane.delete(target.paneId);
            });
          },
          onBlockedCleared: (target) => {
            const requestId = approvalByPane.get(target.paneId);
            if (requestId !== undefined) approval?.cancel(requestId);
          },
        });
        const dispose = (): Promise<void> => manager.dispose();
        try {
          await manager.start();
        } catch (error) {
          await dispose();
          throw error;
        }
        return dispose;
      },
    },
    doctor: async () => {
      const checks = [
        { name: "configuration", ok: config.enabled, detail: config.enabled ? "enabled" : "disabled" },
        { name: "master-workspace", ok: isMishuMasterWorkspace(env), detail: `${env["HERDR_WORKSPACE_ID"] ?? "unknown"} (expected ${config.masterWorkspaceId})` },
        { name: "herdr-agent-identity", ok: (env["HERDR_WORKSPACE_ID"] === undefined) === (env["HERDR_PANE_ID"] === undefined), detail: `${env["HERDR_WORKSPACE_ID"] ?? "native"}/${env["HERDR_PANE_ID"] ?? "native:p1"}` },
        { name: "herdr", ok: herdrSupervisorAvailable(env), detail: herdrSupervisorAvailable(env) ? "available" : "not detected" },
        { name: "delegation", ok: delegation !== undefined, detail: delegation === undefined ? "not installed" : `${delegation.list().length} records` },
        { name: "herdr-assignments", ok: true, detail: `${options.assignmentTracker?.list().length ?? 0} active, ${options.assignmentTracker?.pendingNotifications().length ?? 0} pending notices` },
        { name: "continuity", ok: true, detail: config.continuity.stateDir },
        { name: "dispatch-quarantine", ok: true, detail: "ACTIVE · authorized dispatch to development roles is default-deny; no automatic release path" },
        { name: "message-bus", ok: true, detail: `structured Agent Handoff · ${config.messages.maxBodyChars} inline chars max · 8000 absolute ceiling` },
      ];
      return checks;
    },
  };
}
