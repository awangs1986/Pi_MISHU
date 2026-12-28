import assert from "node:assert/strict";
import test from "node:test";

test("only an explicit assignment through completion binds all original constraints to one supervised objective", async () => {
  const {resolveAssignment} = await import("pi-coffee-mishu/core");
  const directory = [{id:"p",title:"海港"}];
  const work = "核对接口文档，保留现有参数，不得部署";
  assert.deepEqual(resolveAssignment(directory,"派工给海港：" + work + "，做到完成再通知我。"),
    {action:"dispatch",id:"p",work,goal:true});
  assert.deepEqual(resolveAssignment(directory,"派工给海港：" + work), {action:"dispatch",id:"p",work});
  for (const text of ["海港完成后通知我", "派工给海港：做到完成再通知我", "仅信息通知：派工给海港：生成 a.md，做到完成再通知我",
    "派工给海港：只查询进度，做到完成再通知我", "派工给海港：生成 a.md，派工给B：运行测试，做到完成再通知我"])
    assert.equal(resolveAssignment(directory,text),undefined);
});

test("the foreground reports only proven native goal starts, existing goals and unknown delivery", async () => {
  const {foregroundContext} = await import("pi-coffee-mishu/core");
  const status = {schemaVersion:1,selected:true,enabled:true,revision:2,targets:[{id:"p",title:"海港"}]};
  const show = (state:string,nativeConfirmed:boolean) => foregroundContext(status,
    "派工给海港：核对接口，做到完成再通知我",
    {schemaVersion:1,revision:2,id:"p",state,mode:"goal",nativeConfirmed});
  assert.match(show("running",true),/原对话.*目标.*自行推进/u);
  assert.match(show("conflict",false),/已有.*目标.*未.*派工/u);
  assert.match(show("running",false),/核实.*不要重派/u);
});
