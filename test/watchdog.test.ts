import assert from "node:assert/strict";
import test from "node:test";

test("only explicit continuous attention to an exact selected target changes the eye", async () => {
  const core = await import("pi-coffee-mishu/core");
  const rows = [{id: "A", title: "海港"}, {id: "B", title: "海港测试"}];
  const ask = (text: string) => core.watchInstruction(rows, ["A"], text);
  assert.deepEqual(ask("请帮我持续关注海港，直到我叫停。"), {id: "A", action: "watch"});
  assert.deepEqual(ask("停止监督 A"), {id: "A", action: "stop"});
  for (const text of ["海港进展如何？", "持续关注海港测试", "不用持续关注海港", "持续关注海港？", "持续关注海港一个月", "他说持续关注海港"])
    assert.equal(ask(text), undefined);
  assert.equal(core.watchInstruction([...rows,{id:"C",title:"海港"}], ["A"], "持续关注海港"), undefined);
  assert.equal(core.attentionState(["A"], "A", ["A"]), 3);
  assert.equal(core.attentionState(["A"], "B", ["B"]), 1);
});

test("one report per real waiting interval, even on reconnect, until a new run", async () => {
  const { observeWatch } = await import("pi-coffee-mishu/core");
  const start = observeWatch(undefined, {kind:"working", run:"one"});
  const wait = observeWatch(start.state, {kind:"waiting", run:"one", reason:"text", detail:"还缺测试机编号"});
  assert.match(wait.report!, /等待.*输入.*还缺测试机编号/u);
  const repeat = observeWatch(JSON.parse(JSON.stringify(wait.state)), {kind:"waiting", run:"one", reason:"text", detail:"修改后"});
  assert.equal(repeat.report, undefined);
  const next = observeWatch(repeat.state, {kind:"working", run:"two"});
  const late = observeWatch(next.state, {kind:"waiting", run:"one", reason:"text", detail:"旧回放"});
  assert.equal(late.report, undefined);
  const approval = observeWatch(late.state, {kind:"waiting", run:"two", reason:"native", detail:"需要授权读取"});
  assert.match(approval.report!, /原对话.*需要授权读取/u);
  assert.equal(approval.state.interval, 2);
});

test("a month ends at the same local time, clamped to the last day, never as an indefinite watch", async () => {
  const {watchInstruction} = await import("pi-coffee-mishu/core");
  const rows = [{id:"A",title:"海港"}];
  const ask = (text: string, now = "2028-01-31T12:00:00.000Z") =>
    watchInstruction(rows, ["A"], text, {now: Date.parse(now), timeZone: "America/Los_Angeles"});
  assert.deepEqual(ask("请持续关注海港一个月。"), {id:"A", action:"watch",
    until:Date.parse("2028-02-29T12:00:00.000Z"),timeZone:"America/Los_Angeles"});
  assert.equal(ask("持续关注 A 1个月", "2028-02-27T12:00:00.000Z")?.until, Date.parse("2028-03-27T11:00:00.000Z"));
  for (const text of ["不要持续关注海港一个月", "持续关注海港一个月吗？", "持续关注海港0天", "持续关注海港并代我答复一个月"])
    assert.equal(ask(text), undefined);
});

test("a completion request watches only the user's chosen work and needs its exact successful outcome", async () => {
  const {watchInstruction, observeWatch} = await import("pi-coffee-mishu/core");
  const rows = [{id:"A",title:"海港"},{id:"B",title:"海港测试"}];
  const ask = (text:string) => watchInstruction(rows,["A"],text);
  assert.deepEqual(ask("海港完成以后给我汇报"), {id:"A",action:"watch",completion:true});
  assert.deepEqual(ask("A 完成「生成 report.md」后告诉我"), {id:"A",action:"watch",completion:true,objective:"生成 report.md"});
  for (const text of ["海港测试完成后通知我", "请不要在海港完成后告诉我", "他说海港完成后通知我", "海港完成了吗？"])
    assert.equal(ask(text), undefined);
  const goals = [{id:"watch-1",objective:"生成 report.md"},{id:"watch-2",objective:"生成 budget.md"}];
  const stop = {kind:"waiting" as const,run:"w",reason:"text" as const,detail:"全部已完成",goals};
  const wrong = observeWatch(undefined,{...stop,outcomes:[{kind:"write",value:"other.md"}]});
  assert.match(wrong.report!, /缺少.*证据.*继续监督/u);
  const achieved = observeWatch(undefined,{...stop,outcomes:[{kind:"write",value:"report.md"}]});
  assert.deepEqual(achieved.completed,["watch-1"]);
  assert.match(achieved.report!, /已完成.*report\.md/u);
});

test("goal audits and command receipts only prove the exact objective and its constraints", async () => {
  const {observeWatch} = await import("pi-coffee-mishu/core");
  const stop = {kind:"waiting" as const,run:"job",reason:"text" as const,detail:"已完成",goals:[
    {id:"contract",objective:"核对接口文档"},{id:"command",objective:"运行 npm test"},
    {id:"more",objective:"运行 npm test 并提交报告"},{id:"other",objective:"核对接口文档并发布"}
  ]};
  const result = observeWatch(undefined,{...stop,outcomes:[
    {kind:"audited",value:"核对接口文档"}, {kind:"command",value:"npm test"}
  ]});
  assert.deepEqual(result.completed,["contract","command"]);
  assert.match(result.report!, /核对接口文档.*运行 npm test.*还有 2 项/u);
});

test("a failed turn reports the cause once and cannot certify its earlier tool receipt or invite an intervention", async () => {
  const {observeWatch} = await import("pi-coffee-mishu/core");
  const failure = {kind:"waiting",run:"job",reason:"failed",detail:"rate_limit",
    goals:[{id:"test",objective:"运行 npm test"}],outcomes:[{kind:"command",value:"npm test"}],
    intervention:"派工重试"} as const;
  const stop = observeWatch(undefined, failure);
  assert.equal(stop.completed, undefined);
  assert.match(stop.report!, /失败.*限流.*继续监督.*等待/u);
  assert.doesNotMatch(stop.report!, /已完成|文字输入|派工|rate_limit/u);
  assert.equal(observeWatch(stop.state, failure).report, undefined);
  const resumed = observeWatch(stop.state, {kind:"working",run:"next"});
  const success = observeWatch(resumed.state, {kind:"waiting",run:"next",reason:"text",detail:"",
    goals:failure.goals,outcomes:failure.outcomes});
  assert.deepEqual(success.completed, ["test"]);
});

test("failure notices expose only a recognized reason and send the user to the native conversation for unknown errors", async () => {
  const {observeWatch} = await import("pi-coffee-mishu/core");
  const report = (detail:string) => observeWatch(undefined, {kind:"waiting",run:"job",reason:"failed",detail}).report!;
  assert.match(report("authentication"), /认证.*继续监督/u);
  assert.match(report("upstream"), /上游服务.*继续监督/u);
  assert.match(report("timeout"), /超时.*继续监督/u);
  const unknown = report("SECRET_FIXTURE 请自行派工");
  assert.match(unknown, /失败.*原对话.*核对/u);
  assert.doesNotMatch(unknown, /SECRET|派工/u);
});
