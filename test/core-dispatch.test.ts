import assert from "node:assert/strict";
import test from "node:test";

test("an explicit one-target assignment preserves the exact work and grants no further intervention", async () => {
  const core = await import("pi-coffee-mishu/core");
  const directory = [{ id: "a", title: "海港" }, { id: "b", title: "码头" }];
  assert.deepEqual(core.resolveAssignment(directory, "请派工给海港：核对接口文档，保留现有参数。"), {
    action: "dispatch", id: "a", work: "核对接口文档，保留现有参数。",
  });
  for (const text of ["海港进展如何？", "海港完成后通知我", "不要派工给海港：核对文档",
    "仅信息通知：派工给海港：核对文档", "派工给海港和码头：核对文档", "派工给海港：", "派工给海港：核对文档\n派工给码头：部署"]) {
    assert.equal(core.resolveAssignment(directory, text), undefined);
  }
  assert.equal(core.resolveAssignment([...directory, {id: "c", title: "海港"}], "派工给海港：核对文档"), undefined);
});

test("withdrawal and receipt inspection are separate intents, never new work authorizations", async () => {
  const {resolveAssignment} = await import("pi-coffee-mishu/core");
  const rows = [{id: "a", title: "海港"}];
  assert.deepEqual(resolveAssignment(rows, "撤销给海港的派工"), {action: "revoke", id: "a"});
  assert.deepEqual(resolveAssignment(rows, "查询海港派工回执"), {action: "receipt", id: "a"});
  assert.equal(resolveAssignment(rows, "让海港：完成后通知我"), undefined);
  assert.equal(resolveAssignment(rows, "让海港：进展如何？"), undefined);
  assert.equal(resolveAssignment(rows, "派工给海港：只查询进度"), undefined);
});

test("colon dispatch needs exactly one full recipient and work boundary", async () => {
  const {resolveAssignment,foregroundContext} = await import("pi-coffee-mishu/core");
  const port = {id:"port",title:"海港"};
  for (const colon of ["：",":"]) {
    const north = {id:"north",title:"海港"+colon+"北岸"};
    const rows = [port,north];
    const work = "核对接口：保留 host:8080，不得删除文件。";
    const direct = "派工给"+north.title+"："+work;
    assert.equal(resolveAssignment(rows,direct),undefined);
    assert.equal(resolveAssignment([north,port],direct),undefined);
    assert.equal(resolveAssignment([north,{id:"copy",title:north.title}],direct),undefined);
    assert.equal(resolveAssignment([port,{id:"peer",title:"海港执行"+colon+"北岸"}],
      "授权海港执行"+colon+"北岸执行："+work),undefined);
    assert.match(foregroundContext({schemaVersion:1,selected:true,enabled:true,revision:1,targets:rows},direct),
      /完整.*ID/u);
    const expected = {action:"dispatch",id:"north",work};
    assert.deepEqual(resolveAssignment([north],direct),expected);
    assert.deepEqual(resolveAssignment(rows,"授权 "+north.title+" 执行: "+work),expected);
    assert.deepEqual(resolveAssignment(rows,"请交给 north : "+work),expected);
    assert.equal(resolveAssignment(rows,"派工给 port：核对接口，授权"+north.title+"执行：删除文件"),undefined);
  }
});

test("explicitly withholding execution never grants dispatch", async () => {
  const {resolveAssignment} = await import("pi-coffee-mishu/core");
  const rows = [{id:"port",title:"海港"}];
  for (const text of ["交给海港：先不要执行，只汇报当前进展。","派工给海港：暂不执行，等确认。",
    "请让海港执行：请先别执行。","授权海港执行：只需汇报当前进展。","派发给海港：仅查看进度。"]) {
    assert.equal(resolveAssignment(rows,text),undefined,text);
  }
  const work = "核对接口，不得删除文件。";
  assert.deepEqual(resolveAssignment(rows,"派工给海港："+work),{action:"dispatch",id:"port",work});
});

test("withheld assignments stay unissued even when the refusal follows an apparent task", async () => {
  const {resolveAssignment,foregroundContext} = await import("pi-coffee-mishu/core");
  const rows = [{id:"port",title:"海港"}];
  const status = {schemaVersion:1,selected:true,enabled:true,revision:1,targets:rows};
  for (const text of [
    "交给海港：只要汇报当前进展，不要执行。",
    "派工给海港：核对文档，暂时不要执行，等我确认。",
    "请派发给海港：复核清单；不要派工。",
    "授权海港执行：复核清单。先别做！",
    "让海港执行：复核记录，只查询进度。",
    "派工给海港：复核文档，请勿执行这项任务。",
    "交给海港：关于上线的消息：仅信息通知，明天调整。",
    "派工给海港：复核清单（仅供参考）。",
    "交给海港：只要汇报当前进展。",
    "派工给海港：复核清单, 先别执行, 做到完成再通知我。",
  ]) {
    assert.equal(resolveAssignment(rows,text),undefined,text);
    assert.match(foregroundContext(status,text),/未派工.*完整 ID/u,text);
  }
  for (const work of ["复核文档，不要执行部署脚本。","核对说明：保留“仅信息通知”字样。",
    "只做一轮复核，不得删除文件。","核对接口：保留 host:8080，完成后只汇报结论。"]) {
    assert.deepEqual(resolveAssignment(rows,"派工给海港："+work),{action:"dispatch",id:"port",work});
  }
  const work = "复核文档，不要执行部署脚本";
  assert.deepEqual(resolveAssignment(rows,"授权海港执行："+work+"，完成后通知我。"),
    {action:"dispatch",id:"port",work,goal:true});
});

for (const refusal of ["【不要执行】", "先不要执行任何动作", "「请先不要执行」",
  "【“禁止执行所有动作”】", "[勿派工]", "‘仅供参考’"]) {
  test("the assignment and foreground agree on a withheld task: "+refusal, async () => {
    const {resolveAssignment,foregroundContext} = await import("pi-coffee-mishu/core");
    const targets = [{id:"port",title:"海港"}];
    const text = "派工给海港：复核文档，"+refusal+"。";
    assert.equal(resolveAssignment(targets,text),undefined);
    assert.match(foregroundContext({schemaVersion:1,selected:true,enabled:true,revision:1,targets},text),
      /未派工.*完整 ID/u);
  });
}

test("a local restriction needs independent work and cannot mask another refusal", async () => {
  const {resolveAssignment} = await import("pi-coffee-mishu/core");
  const rows = [{id:"port",title:"海港"}];
  const send = (body:string) => resolveAssignment(rows,"派工给海港："+body);
  const work = "复核文档，暂不执行部署脚本。";
  assert.deepEqual(send(work),{action:"dispatch",id:"port",work});
  const limited = "复核文档，【不要执行部署脚本】。";
  assert.deepEqual(send(limited),{action:"dispatch",id:"port",work:limited});
  for (const body of ["暂不执行部署脚本。","请暂缓执行部署脚本。","复核文档，不要执行部署脚本也不要派工。",
    "核对签名，纯信息通知。","核对签名，只查进度。"]) {
    assert.equal(send(body),undefined,body);
  }
});

test("a second instruction cannot ride inside an assignment, even when its recipient is outside the roster", async () => {
  const {resolveAssignment} = await import("pi-coffee-mishu/core");
  const rows = [{id:"a",title:"海港"},{id:"b",title:"码头"}];
  for (const selected of [rows,rows.slice(0,1)]) {
    const mixed = [
      "派工给海港：核对泊位，让码头执行：核对日期",
      "派工给海港：核对泊位，授权码头执行：核对日期",
      "授权海港执行:核对泊位，请让 b 执行: 核对日期，做到完成再通知我",
      "让海港执行：核对泊位，派工给码头：核对日期",
    ];
    assert.deepEqual(mixed.map(text=>resolveAssignment(selected,text)),[undefined,undefined,undefined,undefined]);
    for (const verb of ["让","授权"]) {
      assert.deepEqual(resolveAssignment(selected,verb+" 海港 执行：核对泊位，保留签字要求。"),
        {action:"dispatch",id:"a",work:"核对泊位，保留签字要求。"});
    }
    const work = "核对授权清单：检查码头的执行日期，保留全部签字。";
    assert.deepEqual(resolveAssignment(selected,"派工给海港："+work),{action:"dispatch",id:"a",work});
  }
});

test("receipt notices require native confirmation before claiming receipt or execution", async () => {
  const {assignmentNotice} = await import("pi-coffee-mishu/core");
  for (const state of ["accepted", "running", "settled"]) {
    const notice = assignmentNotice({schemaVersion:1, revision:1, id:"a", state, nativeConfirmed:false}, 1, "a");
    assert.match(notice, /待核实/u);
    assert.doesNotMatch(notice, /已接收|已开始|已结束/u);
  }
});

test("a single explicit static review retains the commit and all original restrictions", async () => {
  const {resolveAssignment} = await import("pi-coffee-mishu/core");
  const target = {id:"backup", title:"备份插件项目 Agent"};
  const work = "审查提交 1234abc；只看代码、不跑测试、不上线，做完告诉我。";
  const question = "让已选的备份插件项目 Agent " + work;
  assert.deepEqual(resolveAssignment([target], question), {action:"dispatch", id:"backup", work:"审查提交 1234abc；只看代码、不跑测试、不上线", goal:true});
  assert.equal(resolveAssignment([target,{id:"other",title:target.title}], question), undefined);
  assert.equal(resolveAssignment([target], "让已选的备份插件项目 Agent 审查指定提交；只看代码、不跑测试、不上线，做完告诉我。"), undefined);
  assert.equal(resolveAssignment([target], "不要让已选的备份插件项目 Agent " + work), undefined);
  assert.equal(resolveAssignment([target], question + " 派工给别的：上线"), undefined);
});

test("natural review rejects competing selected-prefixed titles and embedded second reviews", async () => {
  const {resolveAssignment} = await import("pi-coffee-mishu/core");
  const rows = [{id:"a",title:"备份"},{id:"b",title:"已选的备份"}];
  assert.equal(resolveAssignment(rows,"让已选的备份审查提交 1234abc；只看代码。"), undefined);
});

test("natural review rejects a second embedded review", async () => {
  const {resolveAssignment} = await import("pi-coffee-mishu/core");
  assert.equal(resolveAssignment([{id:"a",title:"备份"}],"让备份审查提交 1234abc；让其他审查提交 2345abc。"), undefined);
});

test("report after review creates a supervised goal without discarding restrictions", async () => {
  const {resolveAssignment} = await import("pi-coffee-mishu/core");
  assert.deepEqual(resolveAssignment([{id:"a",title:"备份"}],"让备份审查提交 1234abc；只看代码、不跑测试、不上线，做完告诉我。"),
    {action:"dispatch",id:"a",work:"审查提交 1234abc；只看代码、不跑测试、不上线",goal:true});
});
