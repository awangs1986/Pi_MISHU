import assert from "node:assert/strict";
import test from "node:test";

test("only verified original WeChat inquiries open a new hour, and a report must belong to that hour", async () => {
  const { wechatWindow, wechatActive } = await import("pi-coffee-mishu/core");
  const at = 1_800_000_000_000;
  const user = { kind: "user" as const, id: "in-1", at, text: "海港进展如何？" };
  assert.equal(wechatWindow(undefined, {...user, text: "收到"}, at), undefined);
  assert.equal(wechatWindow(undefined, user, at + 3_600_001), undefined);
  const first = wechatWindow(undefined, user, at + 30_000);
  assert.deepEqual(first, { id: "in-1", lastUserAt: at });
  assert.equal(wechatActive(first, "in-1", at + 3_600_000), true);
  const report = { kind: "report" as const, id: "out-1", at: at + 3_000_000 };
  assert.deepEqual(wechatWindow(first, report, report.at), first);
  assert.equal(wechatActive(first, "in-1", at + 3_600_001), false);
  const renewed = wechatWindow(first, {...user, id: "in-2", at: at + 3_000_000, text: "收到"}, at + 3_000_100);
  assert.deepEqual(renewed, { id: "in-1", lastUserAt: at + 3_000_000 });
  assert.deepEqual(wechatWindow(renewed, user, at + 3_500_000), renewed);
  assert.equal(wechatActive(renewed, "in-1", at + 6_600_001), false);
  const nextAt = at + 6_700_000;
  const next = wechatWindow(renewed, {...user, id: "in-3", at: nextAt}, nextAt);
  assert.equal(wechatActive(next, "in-1", nextAt), false);
  assert.equal(wechatActive(next, "in-3", nextAt), true);
});

test("a progress acknowledgment never opens report delivery, but the user's short status request does", async () => {
  const { wechatWindow } = await import("pi-coffee-mishu/core");
  const at = 1_800_000_000_000;
  const user = { kind: "user" as const, id: "m", at, text: "收到海港的进度报告了。" };
  assert.equal(wechatWindow(undefined, user, at), undefined);
  assert.deepEqual(wechatWindow(undefined, {...user,text:"海港状态"}, at), {id:"m",lastUserAt:at});
  assert.equal(wechatWindow(undefined, {...user,at:at+10_000,text:"现在进展如何？"},at), undefined);
});

test("a complete review without punctuation opens the window for its late replies", async () => {
  const { wechatWindow, surveyIntent } = await import("pi-coffee-mishu/core");
  const at = 1_800_000_000_000;
  const input = { kind:"user" as const, id:"review-1", at, text:"我关注的任务进展情况和下一步需要做什么" };
  assert.deepEqual(surveyIntent(input.text), { action:"review" });
  assert.deepEqual(wechatWindow(undefined, input, at), { id:"review-1", lastUserAt:at });
  assert.equal(wechatWindow(undefined, {...input, text:"批准复盘补问 0123456789ab"}, at), undefined);
  assert.equal(wechatWindow(undefined, {...input, text:"不要复盘全部关注项"}, at), undefined);
});

test("the original named progress question can receive its supplement without a question mark", async () => {
  const { wechatWindow, resolveProgressQuestion } = await import("pi-coffee-mishu/core");
  const at = 1_800_000_000_000;
  const input = { kind:"user" as const, id:"ask-A", at, text:"海港做到哪一步了" };
  assert.equal(resolveProgressQuestion([{id:"A",title:"海港"}],input.text), "A");
  assert.deepEqual(wechatWindow(undefined, input, at), { id:"ask-A", lastUserAt:at });
  assert.equal(wechatWindow(undefined, {...input,text:"不必问海港做到哪一步了"}, at), undefined);
});

test("a named progress inquiry without punctuation opens the hour at the original message time", async () => {
  const { resolveProgressQuestion, wechatWindow, wechatActive } = await import("pi-coffee-mishu/core");
  const at = 1_800_000_000_000;
  const user = { kind:"user" as const, id:"ask-A", at };
  const receive = (text:string) => wechatWindow(undefined, { ...user, text }, at + 45_000);
  for (const text of ["任务A进展如何了", "请帮我查一下任务A进度咋样了", "任务A状态是什么样的"]) {
    assert.equal(resolveProgressQuestion([{id:"A",title:"任务A"}], text), "A");
    const window = receive(text);
    assert.deepEqual(window, { id:"ask-A", lastUserAt:at }, text);
    assert.equal(wechatActive(window, user.id, at + 3_600_001), false);
  }
  for (const text of ["请先不要问任务A进展如何了", "暂时不用查任务A进展如何？", "仅信息通知：任务A进展如何了", "以后叫我任务A进展"]) {
    assert.equal(receive(text), undefined, text);
  }
});
