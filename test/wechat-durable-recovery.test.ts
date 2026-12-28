import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rename, rm, rmdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { FileWeChatMessageStore, WeChatRoutingGateway, type WeChatLedgerV1 } from "../src/wechat-routing-gateway.ts";

test("overlapping ledger saves commit acknowledgments in order to both the primary and recovery copy", async () => {
  const stateDir = await mkdtemp(join(tmpdir(), "mishu-wechat-saves-"));
  try {
    const store = new FileWeChatMessageStore(stateDir);
    const ledger: WeChatLedgerV1 = { version: 1, inbound: {}, outbound: {} };
    const ids = Array.from({ length: 12 }, (_, index) => `out-${index}`);
    for (const id of ids) {
      ledger.outbound[id] = {
        version: 1, clientId: id, sourceMessageId: "in-1", kind: "progress",
        text: id, createdAt: new Date(0).toISOString(), state: "pending",
      };
    }
    await store.save(ledger);

    const committed: string[] = [];
    const writes = ids.map(async (id) => {
      ledger.outbound[id]!.state = "accepted";
      await store.save(structuredClone(ledger));
      committed.push(id);
    });
    for (const result of await Promise.allSettled(writes)) {
      if (result.status === "rejected") throw result.reason;
    }
    assert.deepEqual(committed, ids);
    const primary = join(stateDir, "wechat", "ledger-v1.json");
    assert.deepEqual(JSON.parse(await readFile(primary, "utf8")), ledger);
    await rename(primary, `${primary}.unavailable`);
    assert.deepEqual(await new FileWeChatMessageStore(stateDir).load(), ledger);
  } finally { await rm(stateDir, { recursive: true, force: true }); }
});

test("a failed ledger write rejects its caller and the next save preserves the submitted acknowledgment", async () => {
  const stateDir = await mkdtemp(join(tmpdir(), "mishu-wechat-retry-"));
  try {
    const store = new FileWeChatMessageStore(stateDir);
    const ledger: WeChatLedgerV1 = {
      version: 1, inbound: {},
      outbound: { reply: {
        version: 1, clientId: "reply", sourceMessageId: "in-1", kind: "final",
        text: "完成", createdAt: new Date(0).toISOString(), state: "pending",
      } },
    };
    const primary = join(stateDir, "wechat", "ledger-v1.json");
    await mkdir(primary, { recursive: true });
    await assert.rejects(store.save(ledger), { syscall: "rename" });
    await rmdir(primary);

    ledger.outbound.reply!.state = "accepted";
    const saved = store.save(ledger);
    // The gateway continues editing its shared ledger while the write is queued.
    delete ledger.outbound.reply;
    await assert.doesNotReject(saved, "a failed ledger write must not prevent the next acknowledgment from being saved");
    assert.equal((await store.load()).outbound.reply?.state, "accepted");
    await rename(primary, `${primary}.unavailable`);
    assert.equal((await store.load()).outbound.reply?.state, "accepted");
  } finally { await rm(stateDir, { recursive: true, force: true }); }
});

test("a replacement gateway resumes one pending outbound exactly once", async () => {
  const stateDir = await mkdtemp(join(tmpdir(), "mishu-wechat-recovery-"));
  try {
    const store = new FileWeChatMessageStore(stateDir);
    const ledger: WeChatLedgerV1 = {
      version: 1,
      inbound: { "in-1": { version: 1, messageId: "in-1", senderId: "owner", text: "继续", receivedAt: new Date(0).toISOString(), state: "admitted", replyClientId: "out-1", authorization: { explicit: true, category: "execution", sourceMessageId: "in-1", sourceText: "继续" } } },
      outbound: { "out-1": { version: 1, clientId: "out-1", sourceMessageId: "in-1", kind: "admission", text: "已持久受理", createdAt: new Date(0).toISOString(), state: "pending" } },
    };
    await store.save(ledger);
    let sends = 0;
    const gateway = new WeChatRoutingGateway({
      ownerSenderId: "owner", store,
      transport: { async sendText(input) { sends += 1; assert.equal(input.clientId, "out-1"); return { accepted: true, clientId: input.clientId }; } },
      secretary: { async quickReply() { return undefined; }, async process() { return {}; } }, primary: { async escalate() {} },
    });
    await gateway.recoverPendingOutbox();
    await gateway.recoverPendingOutbox();
    assert.equal(sends, 1);
    assert.equal((await store.load()).outbound["out-1"]?.state, "accepted");
  } finally { await rm(stateDir, { recursive: true, force: true }); }
});
