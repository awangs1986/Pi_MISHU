import assert from "node:assert/strict";
import test from "node:test";
import * as core from "pi-coffee-mishu/core";

test("foreground context uses only the explicitly recalled fact for an exact current target", () => {
  const targets = [{ id: "A", title: "海港" }];
  const status = { schemaVersion: 1, revision: 9, enabled: true, selected: true, targets,
    memory: { action: "recall", id: "A", key: "验收码", value: "蓝帆-47", at: "2026-12-26T00:00:00.000Z",
      revision: 9, token: "DO_NOT_PROJECT", unrelated: "ANOTHER_NOTE" } };
  const question = "海港的验收码是什么？";
  const context = core.foregroundContext(status, question);
  assert.match(context, /蓝帆-47/);
  assert.doesNotMatch(context, /DO_NOT_PROJECT|ANOTHER_NOTE/);
  const both = { ...status, targets: [...targets, { id: "B", title: "灯塔" }] };
  const lighthouse = { ...both, memory: { ...status.memory, id: "B", value: "灯塔-82" } };
  assert.match(core.foregroundContext(both, question), /蓝帆-47/);
  assert.match(core.foregroundContext(lighthouse, "灯塔的验收码是什么？"), /灯塔-82/);
  assert.doesNotMatch(core.foregroundContext(lighthouse, question), /灯塔-82|蓝帆-47/,
    "a receipt for B cannot supply the requested fact about A, even at the same roster revision");
  for (const text of ["早上好", "海港的收货人是谁？", "不要回忆海港的验收码", "海港进度如何？"]) {
    assert.doesNotMatch(core.foregroundContext(status, text), /蓝帆-47/);
  }
  for (const changed of [{revision: 10}, {targets: []}, {enabled: false},
    {targets: [...targets, {id: "B", title: "海港"}]}]) {
    assert.doesNotMatch(core.foregroundContext({...status, ...changed}, question), /蓝帆-47/);
  }
  assert.deepEqual(core.taskMemoryInstruction(targets, "请记住海港的验收码是蓝帆-47。"),
    {action: "save", id: "A", key: "验收码", value: "蓝帆-47"});
});
