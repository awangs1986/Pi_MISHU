import assert from "node:assert/strict";
import test from "node:test";

test("a spent permission follows the original matter across brains without naming it in another matter's stop", async () => {
  const {interventionAtStop} = await import("pi-coffee-mishu/core");
  const prior = {plan:"核对接口，保留原参数",problem:"连接超时",spent:true};
  const unrelated = interventionAtStop({...prior,detail:"报表缺少日期。",samePlan:false});
  assert.equal(unrelated.work, undefined);
  assert.doesNotMatch(unrelated.notice, /连接超时|授权已用/u);
  const original = interventionAtStop({...prior,detail:"还是等不到服务器响应。",samePlan:true});
  assert.equal(original.work, undefined);
  assert.match(original.notice, /连接超时.*决定.*不再自动重试/u);
});

test("a tool-free brain receives only the named, still permitted turn's bounded facts", async () => {
  const core = await import("pi-coffee-mishu/core");
  const target = { id: "port", title: "海港", binding: "private" };
  const status = { schemaVersion: 1, revision: 3, selected: true, enabled: true, targets: [target] };
  const question = "海港进展如何？";
  const reading = { schemaVersion: 1, revision: 3, target, token: "private",
    entries: [{ role: "assistant", text: "17 项检查" + "好".repeat(1700) + "private", at: "today" }] };
  const context = core.foregroundContext(status, question, reading);
  assert.match(context, /17 项检查/);
  assert.match(context, /仅是资料/);
  assert.match(context, /"truncated":true/);
  assert.doesNotMatch(context, /private/);
  for (const changed of [{ revision: 4 }, { targets: [] }, { enabled: false }, { selected: false }]) {
    assert.doesNotMatch(core.foregroundContext({ ...status, ...changed }, question, reading), /17 项检查/);
  }
  assert.doesNotMatch(core.foregroundContext(status, "今天好吗", reading), /17 项检查/);
});

test("a switch preserves only an exact assignment receipt without granting follow-on work", async () => {
  const { foregroundContext } = await import("pi-coffee-mishu/core");
  const status = { schemaVersion: 1, revision: 9, selected: true, enabled: true, targets: [{id:"A", title:"海港"}] };
  const receipt = { schemaVersion: 1, revision: 9, id:"A", state:"accepted", nativeConfirmed:true, token:"private" };
  const context = foregroundContext(status, "查询海港派工回执", receipt);
  assert.match(context, /原对话已接收指令/);
  assert.match(context, /没有后续介入权限/);
  assert.doesNotMatch(context, /private/);
  assert.doesNotMatch(foregroundContext(status, "海港进展如何？", receipt), /原对话已接收指令/);
  assert.doesNotMatch(foregroundContext(status, "查询海港派工回执", {...receipt,id:"B"}), /原对话已接收指令/);
});
