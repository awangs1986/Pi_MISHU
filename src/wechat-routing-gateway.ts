import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import type { MishuConfig } from "./config.ts";

export type WeChatInboundState = "received" | "admitted" | "routed" | "completed" | "rejected";
export type WeChatOutboundKind = "admission" | "final" | "progress" | "escalation";
export type WeChatOutboundState = "pending" | "accepted";

export interface WeChatInboundMessage { messageId: string; senderId: string; text: string; receivedAt?: string; }
export interface AuthorizationEvidence {
  explicit: boolean;
  category: "conversation" | "status" | "execution" | "stop" | "cancel";
  sourceMessageId: string;
  sourceText: string;
}
export interface WeChatInboundRecord {
  version: 1; messageId: string; senderId: string; text: string; receivedAt: string;
  state: WeChatInboundState; authorization?: AuthorizationEvidence; taskId?: string; replyClientId?: string;
}
export interface WeChatOutboundRecord {
  version: 1; clientId: string; sourceMessageId: string; kind: WeChatOutboundKind;
  text: string; createdAt: string; state: WeChatOutboundState;
}
export interface WeChatLedgerV1 { version: 1; inbound: Record<string, WeChatInboundRecord>; outbound: Record<string, WeChatOutboundRecord>; }

export interface WeChatMessageStore { load(): Promise<WeChatLedgerV1>; save(ledger: WeChatLedgerV1): Promise<void>; }

export class FileWeChatMessageStore implements WeChatMessageStore {
  private readonly path: string;
  private readonly backupPath: string;
  private saveTail: Promise<void> = Promise.resolve();
  constructor(stateDir = join(homedir(), ".local", "state", "mishu")) { this.path = join(stateDir, "wechat", "ledger-v1.json"); this.backupPath = `${this.path}.known-good`; }
  async load(): Promise<WeChatLedgerV1> {
    const parse = async (path: string): Promise<WeChatLedgerV1 | undefined> => {
      try {
        const value = JSON.parse(await readFile(path, "utf8")) as WeChatLedgerV1;
        if (value.version !== 1 || typeof value.inbound !== "object" || typeof value.outbound !== "object") return undefined;
        return value;
      } catch { return undefined; }
    };
    return await parse(this.path) ?? await parse(this.backupPath) ?? { version: 1, inbound: {}, outbound: {} };
  }
  async save(ledger: WeChatLedgerV1): Promise<void> {
    const content = `${JSON.stringify(ledger, null, 2)}\n`;
    const write = this.saveTail.then(() => this.persist(content));
    // Only the queue recovers from a failed write. Its caller still receives the rejection.
    this.saveTail = write.catch(() => undefined);
    return write;
  }
  private async persist(content: string): Promise<void> {
    await mkdir(join(this.path, ".."), { recursive: true, mode: 0o700 });
    const temporary = `${this.path}.${process.pid}.${randomUUID()}.tmp`;
    await writeFile(temporary, content, { encoding: "utf8", mode: 0o600 });
    try { await rename(temporary, this.path); await writeFile(this.backupPath, content, { encoding: "utf8", mode: 0o600 }); }
    catch (error) { await rm(temporary, { force: true }).catch(() => undefined); throw error; }
  }
}

export interface WeChatRoutingTransport { sendText(input: { clientId: string; text: string }): Promise<{ accepted: boolean; clientId: string }>; }
export interface WeChatSecretaryProcessor {
  quickReply(input: WeChatInboundMessage): Promise<string | undefined>;
  process(input: WeChatInboundMessage, evidence: AuthorizationEvidence): Promise<{ taskId?: string; reply?: string }>;
}
export interface WeChatPrimaryEscalator { escalate(input: { sourceMessageId: string; text: string; evidence: AuthorizationEvidence }): Promise<void>; }
export type WeChatRoutingGatewayDependencies = Omit<WeChatRoutingGatewayOptions, "ownerSenderId">;

export function createWeChatRoutingGateway(config: Pick<MishuConfig, "wechat">, dependencies: WeChatRoutingGatewayDependencies): WeChatRoutingGateway {
  return new WeChatRoutingGateway({ ...dependencies, ownerSenderId: config.wechat.ownerSenderId });
}

export interface WeChatRoutingGatewayOptions {
  ownerSenderId: string; ownerSenderAliases?: string[]; store: WeChatMessageStore; transport: WeChatRoutingTransport;
  secretary: WeChatSecretaryProcessor; primary: WeChatPrimaryEscalator; now?: () => number;
  quickReplyWindowMs?: number; maxPendingInbound?: number; maxPendingBytes?: number;
  onRejectedSender?: (input: WeChatInboundMessage) => void | Promise<void>;
}
export interface AdmissionReceipt { accepted: boolean; kind: "final" | "admission" | "rejected"; messageId: string; text: string; clientId?: string; }

function classify(message: WeChatInboundMessage): AuthorizationEvidence {
  const text = message.text.trim();
  const stop = /(?:停止|取消|终止|stop|cancel)/iu.test(text);
  const explicitVerb = /(?:请|帮我|开始|执行|修复|部署|安装|删除|修改|运行|启动|重启|实现|开发|测试|发布|上线)/iu.test(text);
  const status = /(?:状态|进度|怎么样|如何|看看|检查一下|有没有|是否|还剩)/iu.test(text);
  const explicit = explicitVerb || stop;
  return { explicit, category: stop ? (/(?:取消|cancel)/iu.test(text) ? "cancel" : "stop") : explicit ? "execution" : status ? "status" : "conversation", sourceMessageId: message.messageId, sourceText: text };
}
function byteLength(text: string): number { return Buffer.byteLength(text, "utf8"); }

export class WeChatRoutingGateway {
  private readonly ownerSenderIds: ReadonlySet<string>; private readonly store: WeChatMessageStore; private readonly transport: WeChatRoutingTransport;
  private readonly secretary: WeChatSecretaryProcessor; private readonly primary: WeChatPrimaryEscalator; private readonly now: () => number;
  private readonly quickReplyWindowMs: number; private readonly maxPendingInbound: number; private readonly maxPendingBytes: number;
  private readonly onRejectedSender?: (input: WeChatInboundMessage) => void | Promise<void>;
  private ledgerPromise: Promise<WeChatLedgerV1> | undefined; private readonly background = new Set<Promise<void>>();
  private receiveTail: Promise<void> = Promise.resolve();
  constructor(options: WeChatRoutingGatewayOptions) {
    this.ownerSenderIds = new Set([options.ownerSenderId, ...(options.ownerSenderAliases ?? [])].map((value) => value.trim()).filter((value) => value !== "")); this.store = options.store; this.transport = options.transport; this.secretary = options.secretary; this.primary = options.primary;
    this.now = options.now ?? Date.now; this.quickReplyWindowMs = Math.max(1, options.quickReplyWindowMs ?? 1_500);
    this.maxPendingInbound = Math.max(1, options.maxPendingInbound ?? 1_000); this.maxPendingBytes = Math.max(1, options.maxPendingBytes ?? 50 * 1024 * 1024); this.onRejectedSender = options.onRejectedSender;
  }
  async receive(input: WeChatInboundMessage): Promise<AdmissionReceipt> {
    const run = this.receiveTail.then(() => this.receiveInOrder(input));
    this.receiveTail = run.then(() => undefined, () => undefined);
    return run;
  }
  private async receiveInOrder(input: WeChatInboundMessage): Promise<AdmissionReceipt> {
    const ledger = await this.ledger();
    if (!this.ownerSenderIds.has(input.senderId)) {
      if (ledger.inbound[input.messageId] === undefined) {
        ledger.inbound[input.messageId] = { version: 1, messageId: input.messageId, senderId: input.senderId, text: input.text.slice(0, 256), receivedAt: input.receivedAt ?? new Date(this.now()).toISOString(), state: "rejected" };
        await this.save(ledger);
      }
      await Promise.resolve(this.onRejectedSender?.({ ...input, text: input.text.slice(0, 256) })).catch(() => undefined);
      return { accepted: false, kind: "rejected", messageId: input.messageId, text: "" };
    }
    const existing = ledger.inbound[input.messageId];
    if (existing?.replyClientId !== undefined) { const outbound = ledger.outbound[existing.replyClientId]; if (outbound !== undefined) return { accepted: true, kind: outbound.kind === "final" ? "final" : "admission", messageId: input.messageId, text: outbound.text, clientId: outbound.clientId }; }
    if (existing !== undefined) {
      const admission = await this.sendOutbound(ledger, { sourceMessageId: input.messageId, kind: "admission", text: "老板，消息已持久受理，正在由微信秘书处理；完成后我会继续回复您。" });
      existing.state = "admitted"; existing.replyClientId = admission.clientId; await this.save(ledger);
      return { accepted: true, kind: "admission", messageId: input.messageId, text: admission.text, clientId: admission.clientId };
    }
    const pending = Object.values(ledger.inbound).filter((record) => record.state !== "completed" && record.state !== "rejected");
    if (pending.length >= this.maxPendingInbound || pending.reduce((total, record) => total + byteLength(record.text), 0) + byteLength(input.text) > this.maxPendingBytes) return { accepted: false, kind: "rejected", messageId: input.messageId, text: "微信处理队列已满，暂未宣称接收新消息。" };
    const evidence = classify(input);
    const record: WeChatInboundRecord = { version: 1, messageId: input.messageId, senderId: input.senderId, text: input.text, receivedAt: input.receivedAt ?? new Date(this.now()).toISOString(), state: "received", authorization: evidence };
    ledger.inbound[input.messageId] = record; await this.save(ledger);
    const quick = await this.withQuickDeadline(input);
    if (quick !== undefined) { const outbound = await this.sendOutbound(ledger, { sourceMessageId: input.messageId, kind: "final", text: quick }); record.state = "completed"; record.replyClientId = outbound.clientId; await this.save(ledger); return { accepted: true, kind: "final", messageId: input.messageId, text: outbound.text, clientId: outbound.clientId }; }
    const admission = await this.prepareOutbound(ledger, { sourceMessageId: input.messageId, kind: "admission", text: evidence.explicit ? "老板，消息已持久受理，正在由微信秘书处理；完成后我会继续回复您。" : "老板，消息已持久受理，微信秘书正在回复您。" });
    record.state = "admitted"; record.replyClientId = admission.clientId; await this.save(ledger);
    const delivery = this.deliverOutbound(ledger, admission); const processing = this.processLater(input, evidence); const task = Promise.allSettled([delivery, processing]).then(() => undefined);
    this.background.add(task); void task.finally(() => this.background.delete(task)).catch(() => undefined);
    return { accepted: true, kind: "admission", messageId: input.messageId, text: admission.text, clientId: admission.clientId };
  }
  async complete(messageId: string, text: string): Promise<WeChatOutboundRecord> { const ledger = await this.ledger(); const record = ledger.inbound[messageId]; if (record === undefined) throw new Error(`inbound message ${messageId} was not found`); const outbound = await this.sendOutbound(ledger, { sourceMessageId: messageId, kind: "final", text }); record.state = "completed"; await this.save(ledger); return outbound; }
  async progress(messageId: string, text: string): Promise<WeChatOutboundRecord> { const ledger = await this.ledger(); if (ledger.inbound[messageId] === undefined) throw new Error(`inbound message ${messageId} was not found`); return this.sendOutbound(ledger, { sourceMessageId: messageId, kind: "progress", text }); }
  async escalate(messageId: string, text: string): Promise<void> { const ledger = await this.ledger(); const record = ledger.inbound[messageId]; if (record === undefined || record.authorization === undefined || !record.authorization.explicit) throw new Error(`inbound message ${messageId} has no explicit Authorization Evidence`); await this.primary.escalate({ sourceMessageId: messageId, text, evidence: record.authorization }); await this.sendOutbound(ledger, { sourceMessageId: messageId, kind: "escalation", text }); }
  async inspect(messageId: string): Promise<WeChatInboundRecord | undefined> { return (await this.ledger()).inbound[messageId]; }
  async drain(): Promise<void> { await Promise.all([...this.background]); }
  async recoverPendingOutbox(): Promise<void> {
    const ledger = await this.ledger();
    for (const outbound of Object.values(ledger.outbound).filter((candidate) => candidate.state === "pending")) await this.deliverOutbound(ledger, outbound);
  }
  private async withQuickDeadline(input: WeChatInboundMessage): Promise<string | undefined> { let timer: ReturnType<typeof setTimeout> | undefined; const timeout = new Promise<undefined>((resolve) => { timer = setTimeout(() => resolve(undefined), this.quickReplyWindowMs); }); try { return await Promise.race([this.secretary.quickReply(input), timeout]); } finally { if (timer !== undefined) clearTimeout(timer); } }
  private async processLater(input: WeChatInboundMessage, evidence: AuthorizationEvidence): Promise<void> { const result = await this.secretary.process(input, evidence); if (result.taskId !== undefined) { const ledger = await this.ledger(); const record = ledger.inbound[input.messageId]; if (record !== undefined) { record.state = "routed"; record.taskId = result.taskId; await this.save(ledger); } } if (result.reply !== undefined) await this.complete(input.messageId, result.reply); }
  private async prepareOutbound(ledger: WeChatLedgerV1, input: { sourceMessageId: string; kind: WeChatOutboundKind; text: string }): Promise<WeChatOutboundRecord> { const existing = Object.values(ledger.outbound).find((candidate) => candidate.sourceMessageId === input.sourceMessageId && candidate.kind === input.kind && candidate.text === input.text); if (existing !== undefined) return existing; const outbound: WeChatOutboundRecord = { version: 1, clientId: `mishu-wechat:${createHash("sha256").update(`${input.sourceMessageId}:${input.kind}:${input.text}`).digest("hex")}`, sourceMessageId: input.sourceMessageId, kind: input.kind, text: input.text, createdAt: new Date(this.now()).toISOString(), state: "pending" }; ledger.outbound[outbound.clientId] = outbound; await this.save(ledger); return outbound; }
  private async sendOutbound(ledger: WeChatLedgerV1, input: { sourceMessageId: string; kind: WeChatOutboundKind; text: string }): Promise<WeChatOutboundRecord> { return this.deliverOutbound(ledger, await this.prepareOutbound(ledger, input)); }
  private async deliverOutbound(ledger: WeChatLedgerV1, outbound: WeChatOutboundRecord): Promise<WeChatOutboundRecord> { if (outbound.state === "accepted") return outbound; const result = await this.transport.sendText({ clientId: outbound.clientId, text: outbound.text }); if (!result.accepted) throw new Error(`iLink did not accept outbound message ${outbound.clientId}`); outbound.state = "accepted"; await this.save(ledger); return outbound; }
  private ledger(): Promise<WeChatLedgerV1> { if (this.ledgerPromise === undefined) this.ledgerPromise = this.store.load(); return this.ledgerPromise; }
  private async save(ledger: WeChatLedgerV1): Promise<void> { await this.store.save(ledger); }
}

export interface WeChatProgressPolicyOptions { now?: () => number; waitingNoticeMs?: number; keepaliveMs?: number; }
interface ProgressState { startedAt: number; state: string; lastWaitingNoticeAt?: number; lastKeepaliveAt?: number; }
export class WeChatProgressPolicy {
  private readonly now: () => number; private readonly waitingNoticeMs: number; private readonly keepaliveMs: number; private readonly states = new Map<string, ProgressState>();
  constructor(options: WeChatProgressPolicyOptions = {}) { this.now = options.now ?? Date.now; this.waitingNoticeMs = Math.max(1, options.waitingNoticeMs ?? 60_000); this.keepaliveMs = Math.max(this.waitingNoticeMs, options.keepaliveMs ?? 30 * 60_000); }
  observe(taskId: string, state: string): string | undefined { const now = this.now(); const previous = this.states.get(taskId); if (previous === undefined) { this.states.set(taskId, { startedAt: now, state }); return undefined; } if (previous.state !== state) { previous.state = state; return `任务状态已更新：${state}。`; } if (now - previous.startedAt >= this.keepaliveMs && (previous.lastKeepaliveAt === undefined || now - previous.lastKeepaliveAt >= this.keepaliveMs)) { previous.lastKeepaliveAt = now; return "任务仍在处理中，目前没有异常。"; } if (now - previous.startedAt >= this.waitingNoticeMs && previous.lastWaitingNoticeAt === undefined) { previous.lastWaitingNoticeAt = now; return "任务仍在排队处理中，目前没有异常。"; } return undefined; }
}
