import type { ContinuityManager, HandoffSummary } from "./continuity.ts";
import type { AgentMessageBus, AgentMessageInput, AgentMessageType, HandoffArtifactReference, HandoffArtifactStore } from "./message-bus.ts";
import type { AgentRecoveryManager, RecoveryReport } from "./recovery.ts";
import type { MishuContinuityIntegration, MishuSessionContext, MishuToolResult } from "./plugin.ts";

export interface ContinuityTimerApi {
  setInterval(handler: () => void, delayMs: number): ReturnType<typeof setInterval>;
  clearInterval(handle: ReturnType<typeof setInterval>): void;
}

export interface MishuContinuityCoordinatorOptions {
  continuity: ContinuityManager;
  recovery: AgentRecoveryManager;
  messages: AgentMessageBus;
  artifacts?: HandoffArtifactStore;
  paneId: string;
  periodic?: boolean;
  handoffIntervalMs?: number;
  snapshotIntervalMs?: number;
  timers?: ContinuityTimerApi;
}

function record(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

function textResult(text: string, details: unknown): MishuToolResult {
  return { content: [{ type: "text", text }], details };
}

function messageText(message: { messageId: string; sender: string; recipient: string; type: string; subject?: string; body: string; delivery: string }): string {
  return `${message.messageId} · ${message.sender} → ${message.recipient} · ${message.type} · ${message.delivery}${message.subject === undefined ? "" : ` · ${message.subject}`}\n${message.body}`;
}

function messageSummary(message: Awaited<ReturnType<AgentMessageBus["history"]>>[number]) {
  return {
    messageId: message.messageId,
    sender: message.sender,
    recipient: message.recipient,
    type: message.type,
    delivery: message.delivery,
    createdAt: message.createdAt,
    ...(message.subject === undefined ? {} : { subject: message.subject }),
    summary: message.handoff?.summary ?? message.subject ?? "legacy message",
  };
}

function messageSummaryText(message: ReturnType<typeof messageSummary>): string {
  return `${message.messageId} · ${message.sender} → ${message.recipient} · ${message.type} · ${message.delivery}${message.subject === undefined ? "" : ` · ${message.subject}`}\n${message.summary}`;
}

function recentTask(ctx: MishuSessionContext | undefined): string {
  const branch = ctx?.sessionManager?.getBranch?.() ?? [];
  for (let index = branch.length - 1; index >= 0; index -= 1) {
    const entry = record(branch[index]);
    const message = record(entry?.message);
    if (message?.role !== "user") continue;
    const content = message.content;
    if (typeof content === "string" && content.trim() !== "") return content.trim().slice(0, 4_000);
    if (Array.isArray(content)) {
      const value = content.map((item) => record(item)).filter((item) => item?.type === "text" && typeof item.text === "string").map((item) => item!.text as string).join("\n").trim();
      if (value !== "") return value.slice(0, 4_000);
    }
  }
  return "Continue the current Pi session from its latest saved state";
}

function formatRecovery(report: RecoveryReport): string {
  return [
    `Recovery ${report.complete ? "complete" : "partial"} · snapshot ${report.snapshotId}${report.dryRun ? " · dry-run" : ""}`,
    ...report.items.map((item) => `${item.outcome.toUpperCase()} ${item.workspaceLabel} · ${item.originalPaneId}${item.restoredPaneId === undefined ? "" : ` → ${item.restoredPaneId}`} · ${item.detail}`),
  ].join("\n");
}

export class MishuContinuityCoordinator implements MishuContinuityIntegration {
  private readonly continuity: ContinuityManager;
  private readonly recovery: AgentRecoveryManager;
  private readonly messages: AgentMessageBus;
  private readonly artifacts: HandoffArtifactStore | undefined;
  private readonly paneId: string;
  private readonly periodic: boolean;
  private readonly handoffIntervalMs: number;
  private readonly snapshotIntervalMs: number;
  private readonly timers: ContinuityTimerApi;
  private ctx: MishuSessionContext | undefined;
  private handoffTimer: ReturnType<typeof setInterval> | undefined;
  private snapshotTimer: ReturnType<typeof setInterval> | undefined;
  private disposed = false;

  constructor(options: MishuContinuityCoordinatorOptions) {
    this.continuity = options.continuity;
    this.recovery = options.recovery;
    this.messages = options.messages;
    this.artifacts = options.artifacts;
    this.paneId = options.paneId;
    this.periodic = options.periodic ?? true;
    this.handoffIntervalMs = Math.max(1_000, options.handoffIntervalMs ?? 15 * 60_000);
    this.snapshotIntervalMs = Math.max(1_000, options.snapshotIntervalMs ?? 30_000);
    this.timers = options.timers ?? { setInterval, clearInterval };
  }

  async install(ctx?: MishuSessionContext): Promise<() => Promise<void>> {
    this.ctx = ctx;
    this.disposed = false;
    if (this.periodic) {
      await this.recovery.capture().catch(() => undefined);
      this.snapshotTimer = this.timers.setInterval(() => { void this.recovery.capture().catch(() => undefined); }, this.snapshotIntervalMs);
      this.handoffTimer = this.timers.setInterval(() => { void this.writeHandoff(undefined, this.ctx).catch(() => undefined); }, this.handoffIntervalMs);
      this.snapshotTimer.unref?.();
      this.handoffTimer.unref?.();
    }
    return async () => {
      if (this.disposed) return;
      this.disposed = true;
      if (this.snapshotTimer !== undefined) this.timers.clearInterval(this.snapshotTimer);
      if (this.handoffTimer !== undefined) this.timers.clearInterval(this.handoffTimer);
      this.snapshotTimer = undefined;
      this.handoffTimer = undefined;
      if (this.periodic) await Promise.allSettled([this.recovery.capture(), this.writeHandoff(undefined, this.ctx)]);
      this.ctx = undefined;
    };
  }

  async command(args: string, ctx?: MishuSessionContext): Promise<string | undefined> {
    const trimmed = args.trim();
    const [group = "", action = "", ...rest] = trimmed.split(/\s+/u);
    if (group.toLowerCase() === "handoff") {
      const summary = trimmed.slice(group.length).trim() || undefined;
      const handoff = await this.writeHandoff(summary, ctx ?? this.ctx);
      return `Handoff written · ${handoff.path}`;
    }
    if (group.toLowerCase() !== "recovery") return undefined;
    if (action === "status" || action === "") {
      const snapshot = await this.recovery.inspectLatest();
      if (snapshot === undefined) return "No Mishu recovery snapshot is available";
      return [`Recovery snapshot ${snapshot.snapshotId} · ${snapshot.capturedAt}`, ...snapshot.agents.map((agent) => `${agent.workspaceLabel} · ${agent.paneId} · ${agent.status} · ${agent.sessionFile ?? "session unavailable"}`)].join("\n");
    }
    if (action === "snapshot") {
      const snapshot = await this.recovery.capture();
      return `Recovery snapshot written · ${snapshot.snapshotId} · ${snapshot.agents.length} agents`;
    }
    if (action === "restore") return formatRecovery(await this.recovery.restoreLatest({ dryRun: rest.includes("--dry-run") }));
    throw new Error("Usage: /mishu recovery status|snapshot|restore [--dry-run]");
  }

  async message(input: unknown): Promise<MishuToolResult> {
    const params = record(input);
    const action = typeof params?.action === "string" ? params.action : "inbox";
    if (action === "artifact-store") {
      if (this.artifacts === undefined) throw new Error("Handoff Artifact storage is unavailable");
      if (typeof params?.projectScope !== "string" || typeof params.content !== "string") {
        throw new Error("mishu_message artifact-store requires projectScope and content");
      }
      const suggestedRange = Number.isSafeInteger(params.suggestedOffset) && Number.isSafeInteger(params.suggestedLength)
        ? { offset: Number(params.suggestedOffset), length: Number(params.suggestedLength) }
        : undefined;
      const artifact = await this.artifacts.create({
        projectScope: params.projectScope,
        content: params.content,
        sourceCreatedAt: typeof params.sourceCreatedAt === "string" ? params.sourceCreatedAt : new Date().toISOString(),
        ...(suggestedRange === undefined ? {} : { suggestedRange }),
      });
      return textResult(`Handoff Artifact stored · ${artifact.artifactId} · sha256=${artifact.sha256}`, artifact);
    }
    if (action === "artifact-read") {
      if (this.artifacts === undefined) throw new Error("Handoff Artifact storage is unavailable");
      if (params?.artifact === null || typeof params?.artifact !== "object" || Array.isArray(params.artifact)) {
        throw new Error("mishu_message artifact-read requires an artifact reference");
      }
      if (!Number.isSafeInteger(params.offset) || !Number.isSafeInteger(params.length)) {
        throw new Error("mishu_message artifact-read requires offset and length");
      }
      const content = await this.artifacts.read(params.artifact as HandoffArtifactReference, { offset: Number(params.offset), length: Number(params.length) });
      return textResult(content, { artifactId: (params.artifact as HandoffArtifactReference).artifactId, offset: params.offset, length: params.length });
    }
    if (action === "send") {
      if (typeof params?.recipient !== "string" || params.handoff === null || typeof params.handoff !== "object" || Array.isArray(params.handoff)) {
        throw new Error("mishu_message send requires recipient and a structured Agent Handoff");
      }
      const sent = await this.messages.send({
        ...(typeof params.messageId === "string" ? { messageId: params.messageId } : {}),
        sender: this.paneId,
        recipient: params.recipient,
        ...(typeof params.type === "string" ? { type: params.type as AgentMessageType } : {}),
        ...(typeof params.subject === "string" ? { subject: params.subject } : {}),
        handoff: params.handoff as AgentMessageInput["handoff"],
        ...(typeof params.authorizationRef === "string" ? { authorizationRef: params.authorizationRef } : {}),
        ...(typeof params.replyTo === "string" ? { replyTo: params.replyTo } : {}),
      } satisfies AgentMessageInput);
      return textResult(`Message sent · ${sent.messageId} · ${sent.type}`, sent);
    }
    if (action === "ack") {
      if (typeof params?.messageId !== "string") throw new Error("mishu_message ack requires messageId");
      const acknowledged = await this.messages.acknowledge(params.messageId, typeof params.recipient === "string" ? params.recipient : this.paneId);
      return textResult(`Message acknowledged · ${acknowledged.messageId}`, acknowledged);
    }
    if (action === "inbox") {
      const recipient = typeof params?.recipient === "string" ? params.recipient : this.paneId;
      const messages = await this.messages.inbox(recipient, { includeAcknowledged: params?.includeAcknowledged === true });
      const summaries = messages.slice(0, 50).map(messageSummary);
      return textResult(summaries.length === 0 ? `No messages for ${recipient}` : summaries.map(messageSummaryText).join("\n\n"), { messages: summaries });
    }
    if (action === "inspect") {
      if (typeof params?.messageId !== "string") throw new Error("mishu_message inspect requires messageId");
      const messages = await this.messages.history({ includeAcknowledged: true });
      const message = messages.find((item) => item.messageId === params.messageId);
      if (message === undefined) throw new Error(`message ${params.messageId} was not found`);
      return textResult(messageText(message), { message });
    }
    if (action === "history") {
      const messages = await this.messages.history({
        ...(typeof params?.recipient === "string" ? { recipient: params.recipient } : {}),
        includeAcknowledged: params?.includeAcknowledged !== false,
      });
      const summaries = messages.slice(-50).map(messageSummary);
      return textResult(summaries.length === 0 ? "No Mishu messages" : summaries.map(messageSummaryText).join("\n\n"), { messages: summaries });
    }
    throw new Error(`unsupported mishu_message action: ${action}`);
  }

  latestHandoff(): Promise<HandoffSummary | undefined> { return this.continuity.latestHandoff(); }

  private async writeHandoff(summary: string | undefined, ctx: MishuSessionContext | undefined): Promise<HandoffSummary> {
    const snapshot = await this.recovery.capture().catch(() => undefined);
    const cwd = ctx?.cwd ?? process.cwd();
    return this.continuity.createHandoff({
      cwd,
      sessionId: ctx?.sessionManager?.getSessionId?.(),
      sessionFile: ctx?.sessionManager?.getSessionFile?.(),
      taskSummary: summary ?? recentTask(ctx),
      decisions: ["Runtime compatibility is limited to Pi/Picode extensions and Herdr agent management."],
      nextActions: ["Read this handoff, verify live Herdr state, and continue only within current user authorization."],
      agents: snapshot?.agents ?? [],
      handoffCommand: `/mishu handoff${summary === undefined ? "" : ` ${summary}`}`,
    });
  }
}
