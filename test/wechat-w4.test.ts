import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { resolveMishuConfig } from "../src/config.ts";
import { createWeChatRoutingGateway, FileWeChatMessageStore } from "../src/wechat-routing-gateway.ts";
import { createDefaultMishuDependencies } from "../src/defaults.ts";
import { createMishuPlugin } from "../src/plugin.ts";
import { createLazyPicodeWeChatTransport, createPicodeWeChatRuntime, PicodeWeChatAdapter, type PicodeWeChatRuntime } from "../src/picode-wechat-adapter.ts";

let fakeSessionNumber = 0;
class FakePi {
  readonly sessionId = `wechat-fake-session-${++fakeSessionNumber}`;
  readonly tools = new Map<string, unknown>();
  readonly commands = new Map<string, unknown>();
  readonly lifecycle = new Map<string, Array<(event?: unknown, ctx?: unknown) => void | Promise<void>>>();
  readonly eventListeners = new Map<string, Set<(value: unknown) => void>>();
  readonly executions: string[] = [];
  readonly userMessages: string[] = [];
  registerTool(tool: { name: string }): void { this.tools.set(tool.name, tool); }
  registerCommand(name: string, command: unknown): void { this.commands.set(name, command); }
  on(event: string, handler: (value?: unknown, ctx?: unknown) => void | Promise<void>): void { this.lifecycle.set(event, [...(this.lifecycle.get(event) ?? []), handler]); }
  sendMessage(): void {}
  sendUserMessage(content: string): void { this.userMessages.push(content); }
  async exec(command: string, args: string[]): Promise<{ stdout: string; stderr: string; code: number }> { this.executions.push(`${command} ${args.join(" ")}`); return { stdout: "", stderr: "", code: 0 }; }
  async emit(event: string, value?: unknown): Promise<void> {
    const ctx = { sessionManager: { getSessionId: () => this.sessionId, getSessionFile: () => `/tmp/${this.sessionId}.jsonl` } };
    for (const handler of this.lifecycle.get(event) ?? []) await handler(value, ctx);
  }
  readonly events = { on: () => () => {}, emit: () => {} };
}

test("W4 WeChat config is disabled by default and records the dedicated workspace", () => {
  const config = resolveMishuConfig({}, {});
  assert.equal(config.wechat.enabled, false);
  assert.equal(config.wechat.ownerSenderId, "synthetic-owner-id");
  assert.equal(config.wechat.workspaceLabel, "微信秘书");
  assert.equal(config.wechat.workspaceId, "w11");
  assert.equal(config.wechat.paneId, "w11:p1");
  assert.equal(resolveMishuConfig({}, { PICODE_MISHU_WECHAT: "1" }).wechat.enabled, true);
});

test("default plugin startup with WeChat disabled constructs no live transport and acquires no lease", async () => {
  const stateDir = await mkdtemp(join(tmpdir(), "mishu-w4-"));
  const pi = new FakePi();
  let constructed = 0;
  let acquired = 0;
  const env = { PICODE_MISHU_PLUGIN: "1", PICODE_MISHU_WECHAT: "0", PICODE_MISHU_STATE_DIR: stateDir };
  const runtime = createMishuPlugin(pi as never, { enabled: true, resolved: resolveMishuConfig({}, env) }, createDefaultMishuDependencies(pi as unknown as ExtensionAPI, {
    env,
    continuity: { periodic: false },
    wechat: { createRuntime() { constructed += 1; return {
      async acquirePollAuthority() { acquired += 1; return { ownerId: "mishu-wechat-residency" }; },
      async releasePollAuthority() {}, async startPolling() {}, async stopPolling() {},
      async sendText(input) { return { accepted: true, clientId: input.clientId }; }, async status() { return { state: "polling", leaseOwnerId: "mishu-wechat-residency" }; },
    }; } },
  }));
  await pi.emit("session_start");
  assert.equal(constructed, 0);
  assert.equal(acquired, 0);
  assert.equal(runtime.status().running, true);
  await runtime.dispose();
  await rm(stateDir, { recursive: true, force: true });
});

test("enabled WeChat flag starts only the injected fake Picode runtime and routes with configured Owner Sender", async () => {
  const stateDir = await mkdtemp(join(tmpdir(), "mishu-w4-"));
  const pi = new FakePi();
  const env = { PICODE_MISHU_PLUGIN: "1", PICODE_MISHU_WECHAT: "1", PICODE_MISHU_STATE_DIR: stateDir, HERDR_WORKSPACE_ID: "w11", HERDR_PANE_ID: "w11:p1" };
  let acquired = 0;
  const runtime: PicodeWeChatRuntime = {
    async acquirePollAuthority(ownerId) { acquired += 1; return { ownerId }; },
    async releasePollAuthority() {}, async startPolling() {}, async stopPolling() {},
    async sendText(input) { return { accepted: true, clientId: input.clientId }; },
    async status() { return { state: "polling", leaseOwnerId: "mishu-wechat-residency" }; },
  };
  const plugin = createMishuPlugin(pi as never, { enabled: true, resolved: resolveMishuConfig({}, env) }, createDefaultMishuDependencies(pi as unknown as ExtensionAPI, {
    env, continuity: { periodic: false }, wechat: { createRuntime: () => runtime },
  }));
  await pi.emit("session_start");
  assert.equal(acquired, 1);
  await plugin.dispose();

  const config = resolveMishuConfig({}, {});
  const gateway = createWeChatRoutingGateway(config, {
    store: new FileWeChatMessageStore(stateDir),
    transport: { async sendText(input) { return { accepted: true, clientId: input.clientId }; } },
    secretary: { async quickReply() { return "ok"; }, async process() { throw new Error("must not execute"); } },
    primary: { async escalate() {} },
  });
  assert.equal((await gateway.receive({ messageId: "wrong-owner", senderId: "someone-else", text: "请执行" })).accepted, false);
  await rm(stateDir, { recursive: true, force: true });
});

test("non-target workspace never acquires even when WeChat flag is enabled", async () => {
  const stateDir = await mkdtemp(join(tmpdir(), "mishu-w4-"));
  const pi = new FakePi();
  let acquired = 0;
  const env = { PICODE_MISHU_PLUGIN: "1", PICODE_MISHU_WECHAT: "1", PICODE_MISHU_STATE_DIR: stateDir, HERDR_WORKSPACE_ID: "wA", HERDR_PANE_ID: "wA:p1" };
  const plugin = createMishuPlugin(pi as never, { enabled: true, resolved: resolveMishuConfig({}, env) }, createDefaultMishuDependencies(pi as unknown as ExtensionAPI, {
    env, continuity: { periodic: false }, wechat: { createRuntime: () => ({
      async acquirePollAuthority(ownerId) { acquired += 1; return { ownerId }; }, async releasePollAuthority() {},
      async startPolling() {}, async stopPolling() {}, async sendText(input) { return { accepted: true, clientId: input.clientId }; },
      async status() { return { state: "polling" }; },
    }) },
  }));
  await pi.emit("session_start");
  assert.equal(acquired, 0);
  await plugin.dispose();
  await rm(stateDir, { recursive: true, force: true });
});

test("w11 enabled runtime hands inbound messages to the WeChat routing gateway", async () => {
  const stateDir = await mkdtemp(join(tmpdir(), "mishu-w4-"));
  const pi = new FakePi();
  let inbound: ((message: { messageId: string; senderId: string; text: string }) => void | Promise<void>) | undefined;
  let acquired = 0;
  const runtime: PicodeWeChatRuntime = {
    async acquirePollAuthority(ownerId) { acquired += 1; return { ownerId }; }, async releasePollAuthority() {},
    async startPolling() { await inbound?.({ messageId: "live-1", senderId: "synthetic-owner-alias@example.invalid", text: "请检查状态" }); },
    async stopPolling() {}, async sendText(input) { return { accepted: true, clientId: input.clientId }; },
    async status() { return { state: "polling", leaseOwnerId: "mishu-wechat-residency", lastPollAt: new Date().toISOString() }; },
    setInboundHandler(handler) { inbound = handler; },
    ownerSenderAliases() { return ["synthetic-owner-alias@example.invalid"]; },
  };
  const env = { PICODE_MISHU_PLUGIN: "1", PICODE_MISHU_WECHAT: "1", PICODE_MISHU_STATE_DIR: stateDir, HERDR_WORKSPACE_ID: "w11", HERDR_PANE_ID: "w11:p1" };
  const plugin = createMishuPlugin(pi as never, { enabled: true, resolved: resolveMishuConfig({}, env) }, createDefaultMishuDependencies(pi as unknown as ExtensionAPI, {
    env, continuity: { periodic: false },
    wechat: {
      createRuntime: () => runtime,
      secretary: { async quickReply() { return undefined; }, async process(input) { pi.sendUserMessage(input.text); return { taskId: input.messageId }; } },
      timers: { setInterval() { return { unref() {} } as unknown as ReturnType<typeof setInterval>; }, clearInterval() {} },
    },
  }));
  await pi.emit("session_start");
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(acquired, 1);
  assert.deepEqual(pi.userMessages, ["请检查状态"]);
  await plugin.dispose();
  await rm(stateDir, { recursive: true, force: true });
});

test("default w11 Secretary Chat returns the settled assistant reply through iLink Acceptance", async () => {
  const stateDir = await mkdtemp(join(tmpdir(), "mishu-w4-"));
  const pi = new FakePi();
  let inbound: ((message: { messageId: string; senderId: string; text: string }) => void | Promise<void>) | undefined;
  const sent: string[] = [];
  const runtime: PicodeWeChatRuntime = {
    async acquirePollAuthority(ownerId) { return { ownerId }; }, async releasePollAuthority() {},
    async startPolling() { await inbound?.({ messageId: "live-reply", senderId: "synthetic-owner-alias@example.invalid", text: "你好" }); },
    async stopPolling() {}, async sendText(input) { sent.push(input.text); return { accepted: true, clientId: input.clientId }; },
    async status() { return { state: "polling", leaseOwnerId: "mishu-wechat-residency", lastPollAt: new Date().toISOString() }; },
    setInboundHandler(handler) { inbound = handler; },
    ownerSenderAliases() { return ["synthetic-owner-alias@example.invalid"]; },
  };
  const env = { PICODE_MISHU_PLUGIN: "1", PICODE_MISHU_WECHAT: "1", PICODE_MISHU_STATE_DIR: stateDir, HERDR_WORKSPACE_ID: "w11", HERDR_PANE_ID: "w11:p1" };
  const plugin = createMishuPlugin(pi as never, { enabled: true, resolved: resolveMishuConfig({}, env) }, createDefaultMishuDependencies(pi as unknown as ExtensionAPI, {
    env, continuity: { periodic: false }, wechat: { createRuntime: () => runtime, timers: { setInterval() { return { unref() {} } as unknown as ReturnType<typeof setInterval>; }, clearInterval() {} } },
  }));
  await pi.emit("session_start");
  assert.deepEqual(pi.userMessages, ["你好"]);
  await pi.emit("agent_end", { messages: [{ role: "assistant", content: [{ type: "text", text: "这是微信秘书回复。" }] }] });
  assert.equal(sent.at(-1), "这是微信秘书回复。");
  await plugin.dispose();
  await rm(stateDir, { recursive: true, force: true });
});

test("Picode-owned runtime maps inbound and iLink Acceptance without copying protocol", async () => {
  const calls: string[] = [];
  let inboundText = "";
  let releaseCount = 0;
  let poll = 0;
  const runtime = createPicodeWeChatRuntime({
    ownerSenderId: "synthetic-owner-id",
    accountVault: { credentials: () => ({ accountId: "redacted", token: "redacted", baseUrl: "https://ilinkai.weixin.qq.com", userId: "bot" }) },
    tokenLease: { acquire() { calls.push("lease"); return { release() { releaseCount += 1; } }; } },
    guard: { assertWeChatTransportAllowed() { calls.push("guard"); } },
    client: {
      async getUpdates(_credentials, _syncBuf, signal) {
        poll += 1;
        if (poll === 1) return { syncBuf: "next", messages: [{ messageId: "m1", senderId: "synthetic-owner-id", text: "hello" }] };
        await new Promise<void>((resolve) => signal?.addEventListener("abort", () => resolve(), { once: true }));
        return { syncBuf: "next", messages: [] };
      },
      async sendText(_credentials, input) { calls.push(`send:${input.peerId}:${input.clientId}`); },
    },
  });
  runtime.setInboundHandler?.((message) => { inboundText = message.text; });
  const adapter = new PicodeWeChatAdapter(createLazyPicodeWeChatTransport(() => runtime), { ownerId: "mishu-wechat-residency" });
  await adapter.startTransport();
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(inboundText, "hello");
  assert.deepEqual(await adapter.sendText({ clientId: "accepted-1", text: "reply" }), { accepted: true, clientId: "accepted-1" });
  await adapter.stopTransport();
  assert.equal(releaseCount, 1);
  assert.ok(calls.includes("send:synthetic-owner-id:accepted-1"));
});

test("logical Owner Sender remains separate from the Picode-bound outbound peer", async () => {
  let peer = "";
  let contextToken = "";
  let waitForAbort: ((value?: void) => void) | undefined;
  const runtime = createPicodeWeChatRuntime({
    ownerSenderId: "synthetic-owner-id",
    outboundPeerId: () => "picode-bound-peer",
    contextToken: () => "stored-context",
    accountVault: { credentials: () => ({ accountId: "redacted", token: "redacted", baseUrl: "https://ilinkai.weixin.qq.com", userId: "bot" }) },
    tokenLease: { acquire() { return { release() {} }; } },
    client: {
      async getUpdates(_credentials, syncBuf, signal) { await new Promise<void>((resolve) => { waitForAbort = resolve; signal?.addEventListener("abort", () => resolve(), { once: true }); }); return { syncBuf, messages: [] }; },
      async sendText(_credentials, input) { peer = input.peerId; contextToken = input.contextToken ?? ""; },
    },
  });
  const adapter = new PicodeWeChatAdapter(createLazyPicodeWeChatTransport(() => runtime), { ownerId: "mishu-wechat-residency" });
  await adapter.startTransport();
  await adapter.sendText({ clientId: "peer-test", text: "ready" });
  assert.equal(peer, "picode-bound-peer");
  assert.equal(contextToken, "stored-context");
  await adapter.stopTransport();
  waitForAbort?.();
});

test("lazy Picode wrapper does not create or acquire at import, and foreign lease is never released", async () => {
  let created = 0;
  let released = 0;
  let acquired = 0;
  const runtime: PicodeWeChatRuntime = {
    async acquirePollAuthority() { acquired += 1; return { ownerId: "other-owner" }; },
    async releasePollAuthority() { released += 1; },
    async startPolling() {}, async stopPolling() {},
    async sendText(input) { return { accepted: true, clientId: input.clientId }; },
    async status() { return { state: "stopped" }; },
  };
  const transport = createLazyPicodeWeChatTransport(() => { created += 1; return runtime; });
  assert.equal(created, 0);
  const adapter = new PicodeWeChatAdapter(transport, { ownerId: "mishu-wechat" });
  await assert.rejects(adapter.startTransport(), /other-owner/u);
  assert.equal(created, 1);
  assert.equal(acquired, 1);
  assert.equal(released, 0);
  assert.equal(adapter.isRunning(), false);
});

test("Picode wrapper delegates accepted outbound evidence and releases only its own lease", async () => {
  const calls: string[] = [];
  const runtime: PicodeWeChatRuntime = {
    async acquirePollAuthority(ownerId) { calls.push(`acquire:${ownerId}`); return { ownerId }; },
    async releasePollAuthority(ownerId) { calls.push(`release:${ownerId}`); },
    async startPolling() { calls.push("start"); }, async stopPolling() { calls.push("stop"); },
    async sendText(input) { calls.push(`send:${input.clientId}`); return { accepted: true, clientId: input.clientId }; },
    async status() { return { state: "polling", leaseOwnerId: "mishu-wechat" }; },
  };
  const adapter = new PicodeWeChatAdapter(createLazyPicodeWeChatTransport(() => runtime), { ownerId: "mishu-wechat" });
  await adapter.startTransport();
  assert.deepEqual(await adapter.sendText({ clientId: "out-1", text: "accepted" }), { accepted: true, clientId: "out-1" });
  await adapter.stopTransport();
  assert.deepEqual(calls, ["acquire:mishu-wechat", "start", "send:out-1", "stop", "release:mishu-wechat"]);
});
