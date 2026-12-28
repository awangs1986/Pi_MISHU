import assert from "node:assert/strict";
import test from "node:test";
import { WeChatProgressPolicy } from "../src/wechat-routing-gateway.ts";

test("progress notices are emitted only for material changes or bounded waiting thresholds", () => {
  let now = 0;
  const policy = new WeChatProgressPolicy({ now: () => now, waitingNoticeMs: 60_000, keepaliveMs: 30 * 60_000 });
  assert.equal(policy.observe("task-1", "queued"), undefined);
  now = 60_001;
  assert.equal(policy.observe("task-1", "queued"), "任务仍在排队处理中，目前没有异常。");
  assert.equal(policy.observe("task-1", "queued"), undefined);
  now = 120_000;
  assert.equal(policy.observe("task-1", "working"), "任务状态已更新：working。");
  now = 30 * 60_000 + 1;
  assert.equal(policy.observe("task-1", "working"), "任务仍在处理中，目前没有异常。");
});
