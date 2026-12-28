import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { FileWeChatMessageStore, WeChatRoutingGateway, type WeChatRoutingTransport } from "../src/wechat-routing-gateway.ts";

test("the routing gateway gives the Owner Sender a fast final reply and never duplicates an inbound or outbound", async () => {
  const stateDir = await mkdtemp(join(tmpdir(), "mishu-wechat-routing-"));
  try {
    const sent: string[] = [];
    const transport: WeChatRoutingTransport = {
      async sendText(input) { sent.push(`${input.clientId}:${input.text}`); return { accepted: true, clientId: input.clientId }; },
    };
    const gateway = new WeChatRoutingGateway({
      ownerSenderId: "owner",
      store: new FileWeChatMessageStore(stateDir),
      transport,
      now: () => 1_000,
      secretary: {
        async quickReply() { return "老板好，微信秘书在线。"; },
        async process() { return {}; },
      },
      primary: { async escalate() {} },
    });

    const first = await gateway.receive({ messageId: "in-1", senderId: "owner", text: "你好" });
    assert.equal(first.kind, "final");
    assert.equal(first.accepted, true);
    assert.equal(sent.length, 1);
    const duplicate = await gateway.receive({ messageId: "in-1", senderId: "owner", text: "你好" });
    assert.deepEqual(duplicate, first);
    assert.equal(sent.length, 1);
  } finally {
    await rm(stateDir, { recursive: true, force: true });
  }
});

test("long explicit work receives an Admission Receipt, keeps Authorization Evidence, and escalates only to Primary Secretary when requested", async () => {
  const stateDir = await mkdtemp(join(tmpdir(), "mishu-wechat-routing-"));
  try {
    const sent: string[] = [];
    let dispatched = 0;
    let escalated = 0;
    const gateway = new WeChatRoutingGateway({
      ownerSenderId: "owner",
      store: new FileWeChatMessageStore(stateDir),
      transport: { async sendText(input) { sent.push(input.text); return { accepted: true, clientId: input.clientId }; } },
      quickReplyWindowMs: 1,
      now: () => 1_000,
      secretary: {
        async quickReply() { await new Promise((resolve) => setTimeout(resolve, 10)); return undefined; },
        async process() { dispatched += 1; return { taskId: "task-1" }; },
      },
      primary: { async escalate() { escalated += 1; } },
    });

    const receipt = await gateway.receive({ messageId: "in-2", senderId: "owner", text: "请修复并部署服务" });
    assert.equal(receipt.kind, "admission");
    assert.match(receipt.text, /已持久受理/u);
    await gateway.drain();
    assert.equal(dispatched, 1);
    assert.equal(escalated, 0);
    assert.equal((await gateway.inspect("in-2"))?.authorization?.explicit, true);

    await gateway.escalate("in-2", "需要老板确认生产风险");
    assert.equal(escalated, 1);
    assert.ok(sent.some((text) => /需要老板确认/u.test(text)));
  } finally {
    await rm(stateDir, { recursive: true, force: true });
  }
});

test("conversation such as hello reaches the WeChat Secretary Chat without execution authorization or Primary escalation", async () => {
  const stateDir = await mkdtemp(join(tmpdir(), "mishu-wechat-routing-"));
  try {
    let processed = 0;
    let escalated = 0;
    const gateway = new WeChatRoutingGateway({
      ownerSenderId: "owner", store: new FileWeChatMessageStore(stateDir),
      transport: { async sendText(input) { return { accepted: true, clientId: input.clientId }; } },
      secretary: { async quickReply() { return undefined; }, async process(_input, evidence) { processed += 1; assert.equal(evidence.explicit, false); return { taskId: "conversation-1" }; } },
      primary: { async escalate() { escalated += 1; } },
    });
    const result = await gateway.receive({ messageId: "hello-1", senderId: "owner", text: "你好" });
    assert.equal(result.kind, "admission");
    await gateway.drain();
    assert.equal(processed, 1);
    assert.equal(escalated, 0);
    assert.equal((await gateway.inspect("hello-1"))?.authorization?.explicit, false);
  } finally { await rm(stateDir, { recursive: true, force: true }); }
});

test("the logical Owner alias and bound iLink sender are equivalent while unknown senders are durably rejected", async () => {
  const stateDir = await mkdtemp(join(tmpdir(), "mishu-wechat-routing-"));
  try {
    let sent = 0;
    const gateway = new WeChatRoutingGateway({
      ownerSenderId: "synthetic-owner-id", ownerSenderAliases: ["synthetic-owner-alias@example.invalid"], maxPendingInbound: 3, maxPendingBytes: 100,
      store: new FileWeChatMessageStore(stateDir),
      transport: { async sendText() { sent += 1; return { accepted: true, clientId: "x" }; } },
      secretary: { async quickReply() { return "ok"; }, async process() { return {}; } },
      primary: { async escalate() {} },
    });
    assert.equal((await gateway.receive({ messageId: "alias", senderId: "synthetic-owner-id", text: "你好" })).accepted, true);
    assert.equal((await gateway.receive({ messageId: "ilink", senderId: "synthetic-owner-alias@example.invalid", text: "你好" })).accepted, true);
    assert.equal((await gateway.receive({ messageId: "bad", senderId: "intruder", text: "hello" })).accepted, false);
    assert.equal((await gateway.inspect("bad"))?.state, "rejected");
    assert.equal(sent, 2);
  } finally {
    await rm(stateDir, { recursive: true, force: true });
  }
});
