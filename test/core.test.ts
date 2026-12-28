import assert from "node:assert/strict";
import test from "node:test";

test("only ten distinct choices may be confirmed and clearing all is an explicit valid edit", async () => {
  const { validSelection } = await import("pi-coffee-mishu/core");
  assert.equal(validSelection([]), true);
  assert.equal(validSelection(["a", "a"]), false);
  assert.equal(validSelection(["a","b","c","d","e","f","g","h","i","j"]), true);
  assert.equal(validSelection(["a","b","c","d","e","f","g","h","i","j","k"]), false);
});

test("the roster retains selected older conversations before the latest ten without backfilling overlaps", async () => {
  const { recentTargets } = await import("pi-coffee-mishu/core");
  const rows = Array.from({ length: 21 }, (_, id) => ({ id: String(id), lastCommunicationAt: id }));
  const selected = ["3", "1", "2", "4", "5", "6", "7", "8", "9", "0"];
  const latest = ["20", "19", "18", "17", "16", "15", "14", "13", "12", "11"];
  assert.deepEqual(recentTargets(rows, selected).map(r => r.id), [...selected, ...latest]);
  assert.deepEqual(recentTargets(rows, ["1", "11", "1", "gone"]).map(r => r.id),
    ["1", "11", "20", "19", "18", "17", "16", "15", "14", "13", "12"]);
});

test("the portable roster lists ten most recent conversations and permits only an exact selected progress query", async () => {
  const core = await import("pi-coffee-mishu/core");
  assert.equal(core.MISHU_HOST_API_VERSION, 1);
  const targets = [
    { id: "B", title: "航运测试", lastCommunicationAt: 0 },
    { id: "A", title: "航运", lastCommunicationAt: 0 },
    ...Array.from({ length: 9 }, (_, i) => ({ id: String(i), title: "开发组" + i, lastCommunicationAt: i + 1 })),
  ];
  assert.deepEqual(core.recentTargets(targets).map(row => row.id), ["8","7","6","5","4","3","2","1","0","A"]);
  const roster = ["A"];
  assert.equal(core.attentionState(roster, "B"), 1);
  assert.equal(core.attentionState(roster, "A"), 2);
  assert.equal(core.progressTarget(roster, "A"), "A");
  assert.equal(core.progressTarget(roster, "B"), undefined);
  assert.equal(core.resolveProgressQuestion(targets, "帮我看看航运现在的进展怎么样？"), "A");
  assert.equal(core.resolveProgressQuestion(targets, "航运测试的进度"), "B");
  assert.equal(core.resolveProgressQuestion(targets, "A 进展如何？"), "A");
  assert.equal(core.resolveProgressQuestion(targets, "不要查看航运的进展"), undefined);
  assert.equal(core.resolveProgressQuestion(targets, "请派工给航运"), undefined);
  assert.equal(core.resolveProgressQuestion(targets, "航运和航运测试的进度"), undefined);
  assert.equal(core.resolveProgressQuestion([...targets, { id: "C", title: "航运" }], "航运进展"), undefined);
});

test("a literal title outranks removable words and cannot be shortened to reach another selected item", async () => {
  const { resolveProgressQuestion, progressTarget } = await import("pi-coffee-mishu/core");
  const directory = [
    { id: "A", title: "航运" },
    { id: "B", title: "航运任务" },
    { id: "C", title: "任务航运" },
    { id: "D", title: "航运项目" },
  ];
  for (const target of directory.slice(1)) {
    const id = resolveProgressQuestion(directory, target.title + "进展如何？");
    assert.equal(id, target.id);
    assert.equal(progressTarget(["A"], id!), undefined);
  }
  assert.equal(resolveProgressQuestion(directory, "航运的最新进度"), "A");
});

test("the owner's progress wording stays an exact read request, never authority to act", async () => {
  const core = await import("pi-coffee-mishu/core");
  const rows = [{id:"port",title:"任务A"},{id:"A",title:"任务A二期"}];
  for (const question of ["任务A进展如何了", "请帮我看看任务A的进度如何了？", "任务A进展怎么样了？",
    "任务A的进展怎样了", "任务A最近的进展咋样了？"]) {
    assert.equal(core.isProgressQuestion(question), true, question);
    assert.equal(core.resolveProgressQuestion(rows,question), "port", question);
    assert.equal(core.resolveAssignment(rows,question), undefined);
    assert.equal(core.watchInstruction(rows,["port"],question), undefined);
    assert.equal(core.resolveIntervention(rows,["port"],question), undefined);
  }
  assert.equal(core.resolveProgressQuestion([{id:"A",title:"港口"}],"任务A进展如何了"), "A");
  const phrase = "任务A进展如何了";
  assert.equal(core.resolveProgressQuestion([...rows,{id:"twin",title:"任务A"}],phrase), undefined);
  assert.equal(core.progressTarget(["A"],core.resolveProgressQuestion(rows,phrase)!), undefined);
  for (const question of ["不要查任务A进展如何了","请别问任务A进展如何了","先不用看任务A进展如何了",
    "别告诉我任务A进展如何了","请勿查询任务A进展如何了","“任务A进展如何了”是什么意思？",
    "任务A和任务A二期进展如何了","任务A进展如何了，另外派工给A：复核报告"]) {
    assert.equal(core.resolveProgressQuestion(rows,question), undefined, question);
  }
});


test("the original spoken question projects the uniquely selected task's verified progress", async () => {
  const core = await import("pi-coffee-mishu/core");
  const question = "看看我的载酒江湖如何了";
  for (const title of ["《载酒江湖》", "载酒江湖"]) {
    const target = {id:"story-1", title};
    const status = {schemaVersion:1, selected:true, enabled:true, revision:3, targets:[target]};
    const reading = {schemaVersion:1, revision:3, target, entries:[
      {role:"assistant", at:"2026-12-28T00:00:00Z", text:"已核对 17 项，下一步等待验收。"},
    ]};
    assert.equal(core.resolveProgressQuestion([target], question), target.id, title);
    const context = core.foregroundContext(status, question, reading);
    assert.match(context, /已核对 17 项，下一步等待验收/u, title);
    assert.match(context, /"id":"story-1"/u, title);
  }
});


test("spoken progress resolves only an unambiguous authorized identity and grants no action", async () => {
  const core = await import("pi-coffee-mishu/core");
  const question = "看看我的载酒江湖如何了";
  const target = {id:"story-1", title:"《载酒江湖》"};
  const rival = {id:"story-2", title:"《我的载酒江湖》"};
  const similar = {id:"story-3", title:"《载酒江湖2》"};
  assert.equal(core.isProgressQuestion(question), true);
  assert.equal(core.resolveProgressQuestion([target, similar], question), target.id);
  assert.equal(core.resolveProgressQuestion([target, rival], question), undefined);
  assert.equal(core.resolveProgressQuestion([target, {...target,id:"twin"}], question), undefined);
  assert.equal(core.progressTarget([similar.id], core.resolveProgressQuestion([target, similar], question)!), undefined);
  assert.equal(core.resolveProgressQuestion([similar], question), undefined);
  assert.equal(core.resolveProgressQuestion([target], "不要看看我的载酒江湖如何了"), undefined);
  assert.equal(core.resolveProgressQuestion([target], "“看看我的载酒江湖如何了”是什么意思？"), undefined);
  assert.equal(core.resolveAssignment([target], question), undefined);
  assert.equal(core.resolveIntervention([target], [target.id], question), undefined);
  assert.equal(core.watchInstruction([target], [target.id], question), undefined);
});

test("spoken progress does not choose between a literal title and a request prefix", async () => {
  const core = await import("pi-coffee-mishu/core");
  const targets = [
    { id: "literal", title: "看看我的载酒江湖" },
    { id: "story", title: "《载酒江湖》" },
  ];
  assert.equal(core.resolveProgressQuestion(targets, "看看我的载酒江湖如何了"), undefined);
});
