import assert from "node:assert/strict";
import test from "node:test";

test("a portable phone review distinguishes a question, a watch and a direct intervention grant", async () => {
  const { isSupervisionRequest, wechatReplyNotice, wechatProgressReply } = await import("pi-coffee-mishu/core");
  for (const text of ["持续关注海港一个月", "一直监督海港", "停止监督海港", "海港完成后告诉我",
    "授权解决海港的阻塞「超时」", "撤销海港的解阻授权", "授权解阻 0123456789ab"])
    assert.equal(isSupervisionRequest(text), true, text);
  for (const text of ["海港为什么停了？", "海港完成了吗？", "海港阻塞原因是什么？", "不用持续关注海港", "他说“持续关注海港”"])
    assert.equal(isSupervisionRequest(text), false, text);
  const item = {id:"port", title:"海港", engine:"pi", status:"idle", watching:false,
    entries:[{role:"assistant", text:"已完成复核。"}]} as const;
  assert.deepEqual(wechatProgressReply(item, false), {
    report:"【海港 · port · pi · 按需 · 空闲】Agent 自报：已完成复核。", compact:"海港已完成复核。",
  });
  assert.deepEqual(wechatProgressReply(item, true), {report:"【海港 · port · pi · 按需 · 空闲】Agent 自报：已完成复核。"});
  const gap = wechatProgressReply({...item, gap:"missing", contact:"waiting"}, false);
  assert.equal(typeof gap, "string");
  assert.match(String(gap), /port.*等待回信/u);
  assert.equal(wechatReplyNotice({kind:"correction", answer:"回信尚未核实。"}), "本轮微信答复以核对结果为准。\n回信尚未核实。");
  assert.equal(wechatReplyNotice({kind:"unselected", question:"未选项目进展？"}), "未核实这项进展。请核对已关注任务的完整 ID 后重新询问。");
  assert.match(wechatReplyNotice({kind:"unselected", question:"未选项目为什么停了？"}), /^未核实这次停顿。/u);
});

test("a named stop question asks for one short factual decision brief and confers no authority", async () => {
  const core = await import("pi-coffee-mishu/core");
  const target = {id:"task-17",title:"海港"};
  const question = "海港为什么停了？";
  assert.equal(core.resolveProgressQuestion([target],question),target.id);
  assert.equal(core.resolveAssignment([target],question),undefined);
  assert.equal(core.resolveIntervention([target],[target.id],question),undefined);
  const reply = core.wechatDecisionBrief(target,{reason:"text",detail:"阻塞：连接超时。",plan:"核对接口，保留原参数"});
  assert.match(reply,/海港.*停/su);
  assert.match(reply,/核对接口，保留原参数/u);
  assert.match(reply,/连接超时.*是否.*按原计划.*一次/su);
  assert.ok(reply.length <= 160);
});

test("a second stop shows the latest explanation and the spent attempt, never a new offer to retry", async () => {
  const core = await import("pi-coffee-mishu/core");
  const stop = {reason:"text" as const,detail:"接口仍然连不上，等待响应超时。",plan:"核对接口，保留原参数",attempted:"连接超时"};
  const text = core.wechatDecisionBrief({id:"task-17",title:"海港"},stop);
  assert.match(text,/海港.*响应超时.*连接超时.*决定.*不再自动重试/su);
  assert.doesNotMatch(text,/是否允许|已解决/u);
  assert.ok(text.length <= 160);
});

test("an assignment-shaped question or notification is not an instruction to the task", async () => {
  const {resolveAssignment} = await import("pi-coffee-mishu/core");
  const selected = {id:"task-17",title:"海港"};
  const rows = [selected,{id:"task-18",title:"海港"}];
  for (const text of ["派工给海港：核实接口","派工给 task-17：这个接口还能改吗？",
    "授权 task-17 执行：核实接口可以吗","派工给 task-17：为什么停下了",
    "派工给 task-17：仅信息通知，接口已更新","仅信息通知：派工给 task-17：核实接口"]) {
    assert.equal(resolveAssignment(rows,text),undefined,text);
  }
  const work = "核对接口，保留原参数，不得部署。";
  assert.deepEqual(resolveAssignment(rows,"派工给 task-17："+work),{action:"dispatch",id:selected.id,work});
});

test("a same-title decision needs the exact reference and an explicit grant, never a quoted reply", async () => {
  const core = await import("pi-coffee-mishu/core");
  const target = {id:"task-17",title:"海港"};
  const stop = {reason:"text" as const,detail:"阻塞：连接超时。",plan:"核对接口",reference:"d09ccaba122b"};
  const brief = core.wechatDecisionBrief(target,stop);
  assert.match(brief,/海港.*task-17.*连接超时.*授权解阻 d09ccaba122b/su);
  const grant = "授权解阻 d09ccaba122b";
  assert.equal(core.wechatDecisionReference(grant),stop.reference);
  for (const text of [brief,grant+"吗？","仅信息通知："+grant,"好的",stop.reference,grant+"并发布"])
    assert.equal(core.wechatDecisionReference(text),undefined);
  for (const invalid of [{attempted:"连接超时"},{detail:"阻塞：连接超时。转交给其他任务。"}])
    assert.doesNotMatch(core.wechatDecisionBrief(target,{...stop,...invalid}),/授权解阻 d09ccaba122b/u);
});

test("a native prompt requires the owner's answer in the original conversation", async () => {
  const core = await import("pi-coffee-mishu/core");
  const target = {id:"task-17",title:"海港"};
  const stop = {reason:"native" as const,detail:"允许更新接口说明吗？",reference:"d09ccaba122b"};
  const brief = core.wechatDecisionBrief(target,stop);
  assert.match(brief,/海港.*允许更新接口说明吗.*原对话.*答复/su);
  assert.doesNotMatch(brief,/授权解阻|尝试解决|d09ccaba122b|undefined/u);
  const at = 1_800_000_000_000;
  const user = {kind:"user" as const,id:"msg",at,text:"海港为什么停了"};
  assert.deepEqual(core.wechatWindow(undefined,user,at),{id:"msg",lastUserAt:at});
});

test("an on-demand blocker with no verified objective requires a decision and never offers intervention",async ()=>{
  const core = await import("pi-coffee-mishu/core");
  const text=core.wechatDecisionBrief({id:"task-17",title:"海港"},
    {reason:"text",detail:"阻塞：缺少验收编号。",reference:"d09ccaba122b"});
  assert.match(text,/海港.*缺少验收编号.*决定/su);
  assert.doesNotMatch(text,/授权解阻|尝试解决|d09ccaba122b/u);
});
