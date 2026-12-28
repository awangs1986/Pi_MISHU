import assert from "node:assert/strict";
import test from "node:test";
import { WeChatResidencyManager, type WeChatResidencyAdapter, type WeChatResidencyStateStore } from "../src/wechat-residency-manager.ts";

test("residency keeps a dedicated WeChat Secretary Chat and restarts a stale Poll Authority", async () => {
  let now = 1_000;
  const calls: string[] = [];
  const adapter: WeChatResidencyAdapter = {
    async start(input) { calls.push(`start:${input.chatSessionId}`); },
    async stop() { calls.push("stop"); },
    async status() { return { state: "polling", leaseOwnerId: "wechatd", lastHealthyAt: new Date(now - 10_000).toISOString() }; },
  };
  const manager = new WeChatResidencyManager(adapter, {
    pollAuthorityId: "wechatd", chatSessionId: "wechat-secretary-session", staleAfterMs: 5_000, now: () => now,
  });

  await manager.start();
  assert.equal((await manager.status()).chatSessionId, "wechat-secretary-session");
  now = 20_000;
  await manager.reconcile();
  assert.deepEqual(calls, ["start:wechat-secretary-session", "stop", "start:wechat-secretary-session"]);
  await manager.stop();
});

test("residency restores known-good state and explicitly records a Replacement Chat", async () => {
  let saved: { version: 1; chatSessionId: string; pollAuthorityId: string; updatedAt: string } | undefined = { version: 1, chatSessionId: "old-chat", pollAuthorityId: "wechatd", updatedAt: new Date(0).toISOString() };
  const store: WeChatResidencyStateStore = { async load() { return saved; }, async save(state) { saved = state; } };
  const started: string[] = [];
  const manager = new WeChatResidencyManager({
    async start(input) { started.push(input.chatSessionId); }, async stop() {},
    async status() { return { state: "polling", leaseOwnerId: "wechatd", lastHealthyAt: new Date().toISOString() }; },
  }, {
    pollAuthorityId: "wechatd", chatSessionId: "new-chat", store,
    replacementChat: { replacedSessionId: "old-chat", reason: "session file unavailable" },
  });
  await manager.start();
  assert.deepEqual(started, ["new-chat"]);
  assert.equal((await manager.status()).replacedSessionId, "old-chat");
  assert.equal(saved?.chatSessionId, "new-chat");
});
