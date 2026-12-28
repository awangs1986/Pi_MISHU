import assert from "node:assert/strict";
import test from "node:test";

test("an explicit request adds an exact older conversation, never a mention or a quoted example", async () => {
  const { resolveRosterRequest } = await import("pi-coffee-mishu/core");
  const rows = [{ id: "old", title: "海港" }, { id: "later", title: "移交记录" }];
  assert.deepEqual(resolveRosterRequest(rows, "请把海港加入关注名单。"), { action: "add", id: "old" });
  assert.deepEqual(resolveRosterRequest(rows, "加入任务 ID：later"), { action: "add", id: "later" });
  for (const text of ["聊聊海港", "不要把海港加入关注名单", "“加入海港”是什么意思？", "持续关注海港", "海港进度"]) {
    assert.equal(resolveRosterRequest(rows, text), undefined);
  }
});

test("similarity may suggest but never select a target, even when one title is an exact match", async () => {
  const { resolveRosterRequest } = await import("pi-coffee-mishu/core");
  const rows = [{ id: "one", title: "海港" }, { id: "two", title: "海港二期" }, { id: "last", title: "西岸" }];
  assert.deepEqual(resolveRosterRequest(rows, "请加入海港"), { action: "choose", ids: ["one", "two"] });
  assert.deepEqual(resolveRosterRequest(rows, "把「海港二期」加入关注名单"), { action: "choose", ids: ["two", "one"] });
  assert.deepEqual(resolveRosterRequest(rows, "添加关注：海港二"), { action: "choose", ids: ["one", "two"] });
  assert.deepEqual(resolveRosterRequest(rows, "加入任务 ID：two"), { action: "add", id: "two" });
  assert.deepEqual(resolveRosterRequest(rows, "确认加入 two"), { action: "confirm", id: "two" });
  assert.deepEqual(resolveRosterRequest(rows, "取消加入"), { action: "cancel" });
});

test("a full roster projects a clear refusal, and a prefixed title is never shortened to a different task", async () => {
  const { foregroundContext, resolveRosterRequest } = await import("pi-coffee-mishu/core");
  const rows = [{ id: "old", title: "任务海港" }, { id: "new", title: "海港" }];
  assert.deepEqual(resolveRosterRequest(rows, "加入任务海港"), {action:"choose",ids:["old","new"]});
  assert.deepEqual(resolveRosterRequest(rows, "加入任务 ID：old"), {action:"add",id:"old"});
  assert.deepEqual(resolveRosterRequest(rows, "加入任务 ID：ol"), {action:"missing"});
  const status = {schemaVersion:1,selected:true,enabled:true,revision:7,targets:[],
    addition:{state:"full",revision:7,private:"secret"}};
  const context = foregroundContext(status,"确认加入 old");
  assert.match(context,/10.*先.*移出/u);
  assert.doesNotMatch(context,/secret/);
  assert.doesNotMatch(foregroundContext({...status,revision:8},"确认加入 old"),/已满/u);
  assert.doesNotMatch(foregroundContext(status,"早上好"),/已满/u);
});

test("full labels retain literal prefixes and suffixes before interpreting a spoken task qualifier", async () => {
  const { resolveRosterRequest } = await import("pi-coffee-mishu/core");
  const port = {id:"old",title:"海港"};
  assert.deepEqual(resolveRosterRequest([port], "把海港任务加入关注名单"), {action:"add",id:"old"});
  assert.deepEqual(resolveRosterRequest([port], "把任务 海港加入关注名单"), {action:"add",id:"old"});
  const prefixed = {id:"first",title:"任务 海港"};
  const suffixed = {id:"second",title:"海港任务"};
  assert.deepEqual(resolveRosterRequest([prefixed], "把任务 海港加入关注名单"), {action:"add",id:"first"});
  assert.deepEqual(resolveRosterRequest([suffixed], "把海港任务加入关注名单"), {action:"add",id:"second"});
  assert.deepEqual(resolveRosterRequest([port,prefixed], "把任务 海港加入关注名单"), {action:"choose",ids:["first","old"]});
  assert.deepEqual(resolveRosterRequest([port,suffixed], "把海港任务加入关注名单"), {action:"choose",ids:["second","old"]});
  assert.deepEqual(resolveRosterRequest([port], "把「海港任务」加入关注名单"), {action:"choose",ids:["old"]});
  assert.deepEqual(resolveRosterRequest([port], "把任务海港加入关注名单"), {action:"choose",ids:["old"]});
});
