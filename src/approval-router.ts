import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { StringEnum } from "./enum-schema.ts";
import { Type } from "typebox";
import { isMishuMasterWorkspace } from "./mishu-routing.ts";
import type { ActionRiskClass } from "./role-capability-policy.ts";

export type ApprovalAction = "once" | "session" | "session-full" | "session-unrestricted" | "global" | "deny";
export type ApprovalOutcome = ApprovalAction | "denied";
export type ApprovalSource = "picode" | "mcp" | "herdr";
export type ApprovalAuditOutcome = ApprovalOutcome | "expired" | "cancelled";

export interface ApprovalRequest {
  requestId: string;
  source: ApprovalSource;
  paneId?: string;
  workspaceLabel?: string;
  agent?: string;
  server?: string;
  tool?: string;
  operation: string;
  riskClass?: ActionRiskClass;
  command?: string;
  reason: string;
  evidence?: string;
  createdAt: string;
  expiresAt?: string;
}

export interface ApprovalAuditEntry { requestId: string; source: ApprovalSource; operation: string; createdAt: string; resolvedAt: string; outcome: ApprovalAuditOutcome; remote: boolean; }
export interface ApprovalResolution { outcome: ApprovalOutcome; remote: boolean; }
export interface ApprovalPending { request: ApprovalRequest; promise: Promise<ApprovalResolution>; }
export interface ApprovalTimerApi { setTimeout(handler: () => void, delayMs: number): ReturnType<typeof setTimeout>; clearTimeout(handle: ReturnType<typeof setTimeout>): void; }
export interface ApprovalRouterDeps {
  notify(request: ApprovalRequest): void | Promise<void>;
  onHerdrResponse?(input: { request: ApprovalRequest; action: ApprovalAction }): Promise<void>;
  now?(): string;
  id?(): string;
  ttlMs?: number;
  timers?: ApprovalTimerApi;
}

function outcomeOf(action: ApprovalAction): ApprovalOutcome { return action === "deny" ? "denied" : action; }
function action(value: string | undefined): ApprovalAction | undefined {
  const normalized = value?.trim().toLocaleLowerCase();
  if (["once", "本次", "允许本次", "批准", "同意"].includes(normalized ?? "")) return "once";
  if (["session", "本会话", "允许本会话"].includes(normalized ?? "")) return "session";
  if (normalized === "session-full" || normalized === "full") return "session-full";
  if (normalized === "session-unrestricted" || normalized === "danger-full-access") return "session-unrestricted";
  if (normalized === "global" || normalized === "always") return "global";
  if (["deny", "denied", "拒绝", "否决"].includes(normalized ?? "")) return "deny";
  return undefined;
}

export function parseApprovalReply(text: string): { requestId?: string; action: ApprovalAction } | undefined {
  const tokens = text.trim().split(/\s+/u).filter(Boolean);
  if (tokens.length === 0) return undefined;
  const first = tokens[0]!;
  const explicit = first === "/approval" || first === "/approve" || first === "approval" || first === "approve";
  if (explicit) {
    const maybeAction = action(tokens.at(-1));
    const requestId = tokens[1];
    return maybeAction === undefined ? (requestId === undefined ? undefined : { requestId, action: "once" }) : { ...(requestId === undefined || requestId === tokens.at(-1) ? {} : { requestId }), action: maybeAction };
  }
  const direct = action(first);
  if (direct === undefined) return undefined;
  return { ...(tokens[1] === undefined ? {} : { requestId: tokens[1] }), action: direct };
}

function safeText(value: string | undefined, limit = 1200): string | undefined {
  if (value === undefined) return undefined;
  return value
    .replace(/-----BEGIN [^-]+PRIVATE KEY-----[\s\S]*?-----END [^-]+PRIVATE KEY-----/giu, "<REDACTED PRIVATE KEY>")
    .replace(/(authorization\s*:\s*\S+)\s+\S+/giu, "$1 <REDACTED>")
    .replace(/(cookie\s*:\s*)[^\r\n]+/giu, "$1<REDACTED>")
    .replace(/(["']?[A-Z0-9_-]*(?:TOKEN|PASSWORD|PASSWD|SECRET|PRIVATE[_-]?KEY|ACCESS[_-]?KEY|API[_-]?KEY)[A-Z0-9_-]*["']?\s*[=:]\s*)(?:"[^"]*"|'[^']*'|\S+)/giu, "$1<REDACTED>")
    .replace(/(--[a-z0-9_-]*(?:token|password|passwd|secret|private[-_]?key|access[-_]?key|api[-_]?key)[a-z0-9_-]*(?:=|\s+))(?:"[^"]*"|'[^']*'|\S+)/giu, "$1<REDACTED>")
    .replace(/(-u\s+)(?:"[^"]*"|'[^']*'|\S+)/giu, "$1<REDACTED>")
    .replace(/([a-z][a-z0-9+.-]*:\/\/)[^\s/@:]+:[^\s/@]+@/giu, "$1<REDACTED>@")
    .slice(0, limit);
}

export function formatApprovalNotification(request: ApprovalRequest): string {
  return ["🚨 紧急权限审批通知", `审批 ID：${request.requestId}`, `来源：${request.source}${request.workspaceLabel === undefined ? "" : ` · ${request.workspaceLabel}`}`,
    ...(request.paneId === undefined ? [] : [`Agent Pane：${request.paneId}`]), ...(request.agent === undefined ? [] : [`Agent：${request.agent}`]), `请求操作：${request.operation}`,
    ...(request.riskClass === undefined ? [] : [`风险等级：${request.riskClass}`]),
    ...(request.server === undefined ? [] : [`MCP Server：${request.server}`]), ...(request.tool === undefined ? [] : [`工具：${request.tool}`]), ...(request.command === undefined ? [] : [`命令：${request.command}`]),
    `风险/原因：${request.reason}`, ...(request.evidence === undefined ? [] : [`现场证据：\n${request.evidence}`]), ...(request.expiresAt === undefined ? [] : [`过期时间：${request.expiresAt}`]),
    "请在 Mishu 中回复：批准/拒绝 <审批 ID>；默认批准仅本次。"].join("\n");
}

function recordApprovalId(): string { return `approval:${Date.now().toString(36)}:${Math.random().toString(36).slice(2, 10)}`; }

export class ApprovalRouter {
  private readonly pending = new Map<string, { request: ApprovalRequest; resolve: (value: ApprovalResolution) => void; settled: boolean; responding: boolean; expired: boolean; controller: AbortController; onResponse?: (action: ApprovalAction, request: ApprovalRequest, signal: AbortSignal) => Promise<void>; timer?: ReturnType<typeof setTimeout> }>();
  private readonly audit: ApprovalAuditEntry[] = [];
  private readonly deps: ApprovalRouterDeps;
  private readonly timers: ApprovalTimerApi;
  constructor(deps: ApprovalRouterDeps) { this.deps = deps; this.timers = deps.timers ?? { setTimeout, clearTimeout }; }
  private now(): string { return this.deps.now?.() ?? new Date().toISOString(); }

  open(input: Omit<ApprovalRequest, "requestId" | "createdAt"> & Partial<Pick<ApprovalRequest, "requestId" | "createdAt">>, fallback?: () => Promise<ApprovalOutcome>, options: { onResponse?: (action: ApprovalAction, request: ApprovalRequest, signal: AbortSignal) => Promise<void> } = {}): ApprovalPending {
    const createdAt = input.createdAt ?? this.now();
    const ttlMs = this.deps.ttlMs ?? 600_000;
    const request: ApprovalRequest = {
      ...input,
      operation: safeText(input.operation, 300) ?? "approval request",
      command: safeText(input.command, 600),
      reason: safeText(input.reason, 600) ?? "unspecified",
      evidence: safeText(input.evidence),
      requestId: input.requestId ?? this.deps.id?.() ?? recordApprovalId(),
      createdAt,
      expiresAt: new Date(Date.parse(createdAt) + ttlMs).toISOString(),
    };
    let settle!: (value: ApprovalResolution) => void;
    const promise = new Promise<ApprovalResolution>((resolve) => { settle = resolve; });
    const entry: { request: ApprovalRequest; resolve: (value: ApprovalResolution) => void; settled: boolean; responding: boolean; expired: boolean; controller: AbortController; onResponse?: (action: ApprovalAction, request: ApprovalRequest, signal: AbortSignal) => Promise<void>; timer?: ReturnType<typeof setTimeout> } = {
      request, resolve: settle, settled: false, responding: false, expired: false, controller: new AbortController(),
      ...(options.onResponse === undefined ? {} : { onResponse: options.onResponse }),
    };
    this.pending.set(request.requestId, entry);
    entry.timer = this.timers.setTimeout(() => { void this.expire(request.requestId); }, ttlMs);
    const localFallback = fallback?.();
    if (localFallback !== undefined) void localFallback.then((outcome) => this.complete(request.requestId, { outcome, remote: false }, outcome)).catch(() => this.complete(request.requestId, { outcome: "denied", remote: false }, "denied"));
    try { const notification = this.deps.notify(request); if (notification !== undefined) void Promise.resolve(notification).catch(() => undefined); } catch { /* fail closed */ }
    return { request, promise };
  }

  private async expire(requestId: string): Promise<void> {
    const entry = this.pending.get(requestId);
    if (entry === undefined || entry.settled) return;
    entry.expired = true;
    entry.controller.abort(new Error(`approval request expired: ${requestId}`));
    if (entry.responding) return;
    entry.responding = true;
    try { await entry.onResponse?.("deny", entry.request, new AbortController().signal); } catch { /* expiry remains fail closed */ }
    this.complete(requestId, { outcome: "denied", remote: false }, "expired");
  }

  async respond(requestId: string, actionValue: ApprovalAction): Promise<ApprovalResolution> {
    const entry = this.pending.get(requestId);
    if (entry === undefined) throw new Error(`approval request not found or already settled: ${requestId}`);
    if (entry.responding) throw new Error(`approval request is already being handled: ${requestId}`);
    if (entry.request.riskClass === "destructive" && !["once", "deny"].includes(actionValue)) {
      this.complete(requestId, { outcome: "denied", remote: false }, "denied");
      throw new Error("destructive approval scope is limited to once");
    }
    if (entry.expired || (entry.request.expiresAt !== undefined && Date.parse(this.now()) >= Date.parse(entry.request.expiresAt))) {
      await this.expire(requestId);
      throw new Error(`approval request expired: ${requestId}`);
    }
    entry.responding = true;
    try { if (entry.onResponse !== undefined) await entry.onResponse(actionValue, entry.request, entry.controller.signal); }
    catch (cause) { entry.responding = false; this.complete(requestId, { outcome: "denied", remote: false }, entry.expired ? "expired" : "denied"); throw cause; }
    if (entry.settled || !this.pending.has(requestId)) throw new Error(`approval request was cancelled while being handled: ${requestId}`);
    if (entry.expired || (entry.request.expiresAt !== undefined && Date.parse(this.now()) >= Date.parse(entry.request.expiresAt))) {
      this.complete(requestId, { outcome: "denied", remote: false }, "expired");
      throw new Error(`approval request expired while being handled: ${requestId}`);
    }
    const result = { outcome: outcomeOf(actionValue), remote: true } as const;
    this.complete(requestId, result, result.outcome);
    return result;
  }

  cancel(requestId: string): boolean { if (!this.pending.has(requestId)) return false; this.complete(requestId, { outcome: "denied", remote: false }, "cancelled"); return true; }
  latestId(): string | undefined { return [...this.pending.keys()].at(-1); }
  list(): ApprovalRequest[] { return [...this.pending.values()].filter((entry) => !entry.settled).map((entry) => entry.request); }
  history(): ApprovalAuditEntry[] { return [...this.audit]; }
  dispose(): void { for (const id of [...this.pending.keys()]) this.cancel(id); }

  private complete(requestId: string, result: ApprovalResolution, auditOutcome: ApprovalAuditOutcome): void {
    const entry = this.pending.get(requestId);
    if (entry === undefined || entry.settled) return;
    entry.settled = true;
    entry.controller.abort(new Error(`approval request settled: ${requestId} (${auditOutcome})`));
    if (entry.timer !== undefined) this.timers.clearTimeout(entry.timer);
    this.pending.delete(requestId);
    this.audit.push({ requestId, source: entry.request.source, operation: entry.request.operation, createdAt: entry.request.createdAt, resolvedAt: this.now(), outcome: auditOutcome, remote: result.remote });
    entry.resolve(result);
  }
}

const PARAMETERS = Type.Object({ action: StringEnum(["list", "history", "respond"] as const), requestId: Type.Optional(Type.String()), decision: Type.Optional(StringEnum(["once", "deny"] as const)), authorizationRef: Type.Optional(Type.String({ description: "Authorization Evidence for the owner's approval decision." })) });
type ApprovalToolDetails = { requests: ApprovalRequest[] } | { history: ApprovalAuditEntry[] } | { requestId: string; result: ApprovalResolution };

export function registerMishuApprovalCoordinator(pi: ExtensionAPI, env: NodeJS.ProcessEnv = process.env, options: { notifyRemote?: (request: ApprovalRequest) => void | Promise<void>; ttlMs?: number } = {}): ApprovalRouter | undefined {
  if (!isMishuMasterWorkspace(env)) return undefined;
  const router = new ApprovalRouter({ ttlMs: options.ttlMs, notify: (request) => { try { pi.appendEntry("mishu-approval", request); } catch { /* pending remains fail closed */ } const remote = options.notifyRemote?.(request); if (remote !== undefined) void Promise.resolve(remote).catch(() => undefined); } });
  registerApprovalResponseTool(pi, router);
  return router;
}

export function registerApprovalResponseTool(pi: ExtensionAPI, router: ApprovalRouter): void {
  pi.registerTool<typeof PARAMETERS, ApprovalToolDetails>({
    name: "mishu_approval", label: "Mishu Approval Relay", description: "List pending approvals, inspect audit history, or respond once/deny after explicit user authorization.",
    promptSnippet: "查看并中转子 Agent 权限审批", promptGuidelines: ["Inspect exact operation before responding.", "Respond only after explicit user authorization."], parameters: PARAMETERS,
    async execute(_toolCallId, params) {
      if (params.action === "list") { const requests = router.list(); return { content: [{ type: "text", text: requests.length === 0 ? "当前没有待处理的权限审批" : requests.map((item) => `${item.requestId} · ${item.source} · ${item.operation} · expires ${item.expiresAt}`).join("\n") }], details: { requests } }; }
      if (params.action === "history") { const history = router.history(); return { content: [{ type: "text", text: history.length === 0 ? "当前没有审批审计记录" : history.map((item) => `${item.requestId} · ${item.outcome} · ${item.resolvedAt}`).join("\n") }], details: { history } }; }
      const requestId = params.requestId ?? router.latestId();
      if (requestId === undefined || params.decision === undefined) throw new Error("mishu_approval respond requires requestId and decision");
      const result = await router.respond(requestId, params.decision);
      return { content: [{ type: "text", text: `已中转审批 ${requestId}: ${result.outcome}` }], details: { requestId, result } };
    },
  });
}
