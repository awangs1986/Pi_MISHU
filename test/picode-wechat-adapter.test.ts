import assert from "node:assert/strict";
import test from "node:test";
import { PicodeWeChatAdapter, type PicodeWeChatTransport } from "../src/picode-wechat-adapter.ts";

test("PicodeWeChatAdapter owns one Poll Authority and exposes iLink Acceptance without claiming phone delivery", async () => {
  const calls: string[] = [];
  const transport: PicodeWeChatTransport = {
    async acquirePollAuthority() { calls.push("acquire"); return { ownerId: "wechatd" }; },
    async releasePollAuthority() { calls.push("release"); },
    async startPolling() { calls.push("start"); },
    async stopPolling() { calls.push("stop"); },
    async sendText(input) { calls.push(`send:${input.clientId}`); return { accepted: true, clientId: input.clientId }; },
    async status() { return { state: "polling", leaseOwnerId: "wechatd", lastPollAt: "2026-08-27T15:00:00.000Z" }; },
  };
  const adapter = new PicodeWeChatAdapter(transport, { ownerId: "wechatd" });

  await adapter.startTransport();
  assert.equal((await adapter.status()).leaseOwnerId, "wechatd");
  assert.deepEqual(calls, ["acquire", "start"]);
  assert.deepEqual(await adapter.sendText({ clientId: "out-1", text: "hello" }), { accepted: true, clientId: "out-1" });
  await adapter.stopTransport();
  assert.deepEqual(calls, ["acquire", "start", "send:out-1", "stop", "release"]);
});

test("PicodeWeChatAdapter fails closed when another Poll Authority owns the account", async () => {
  const adapter = new PicodeWeChatAdapter({
    async acquirePollAuthority() { throw new Error("another poll authority"); },
    async releasePollAuthority() {}, async startPolling() {}, async stopPolling() {},
    async sendText() { return { accepted: true, clientId: "x" }; },
    async status() { return { state: "degraded" }; },
  }, { ownerId: "wechatd" });
  await assert.rejects(adapter.startTransport(), /another poll authority/u);
  assert.equal(adapter.isRunning(), false);
});
