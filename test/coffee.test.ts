import assert from "node:assert/strict";
import { createServer } from "node:http";
import test from "node:test";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import register from "../src/coffee.ts";

type Handler = (...args: any[]) => any;
/** Expected Host body for a Host without manager support (version 1 authorizationRef). */
function legacy(body: any) { const { authorizationQuote, ...rest } = body; return { ...rest, authorizationRef: authorizationQuote }; }
class FakePi {
  tools = new Map<string, any>();
  commands = new Map<string, any>();
  handlers = new Map<string, Handler>();
  active = ["read"];
  registerTool(tool: any) { this.tools.set(tool.name, tool); }
  registerCommand(name: string, command: any) { this.commands.set(name, command); }
  on(name: string, handler: Handler) { this.handlers.set(name, handler); }
  getActiveTools() { return this.active; }
  setActiveTools(names: string[]) { this.active = names; }
}
const target = { id: "target-1", binding: "native-v1", title: "Build", engine: "codex", project: "example", status: "idle" };
async function fixture(run: (pi: FakePi, requests: any[], state: any) => Promise<void>) {
  const requests: any[] = [];
  const state = { selected: true, enabled: false, allowInstructions: false, targets: [] as any[] };
  const server = createServer(async (req, res) => {
    assert.equal(req.url, "/api/mishu/runtime");
    assert.equal(req.headers.authorization, "Bearer isolated-test-capability");
    let raw = ""; for await (const data of req) raw += data;
    const body = JSON.parse(raw); requests.push(body);
    res.setHeader("content-type", "application/json");
    if (body.action === "status") return void res.end(JSON.stringify(state));
    if (body.action === "directory") return void res.end(JSON.stringify({ conversations: (state as any).directory ?? [target], ...((state as any).configuredTargets===undefined?{}:{configuredTargets:(state as any).configuredTargets}) }));
    if (body.action === "history") return void res.end(JSON.stringify((state as any).historyResponse ?? {tasks: [], notes: []}));
    if (body.action === "tasks" && (state as any).tasksError) {res.writeHead(409);return void res.end(JSON.stringify({error:(state as any).tasksError}));}
    if (body.action === "tasks") return void res.end(JSON.stringify((state as any).tasksResponse ?? {tasks: [], nextOffset: null}));
    if (body.action === "setup") Object.assign(state, { enabled: true, targets: body.targets, allowInstructions: body.allowInstructions });
    if (body.action === "disable") state.enabled = false;
    if (body.action === "send") return void res.end(JSON.stringify({ messageId: body.messageId, state: "queued" }));
    if (body.action === "inbox") { (state as any).inboxReads = ((state as any).inboxReads ?? 0) + 1; return void res.end(JSON.stringify({ messages: (state as any).inbox?.() ?? [{ messageId: "msg-1", state: "settled", result: "done" }] })); }
    res.end(JSON.stringify(state));
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const address = server.address(); assert.ok(address && typeof address !== "string");
  const old = { url: process.env.PI_COFFEE_MISHU_URL, token: process.env.PI_COFFEE_MISHU_TOKEN };
  process.env.PI_COFFEE_MISHU_URL = `http://127.0.0.1:${address.port}/api/mishu/runtime`;
  process.env.PI_COFFEE_MISHU_TOKEN = "isolated-test-capability";
  const pi = new FakePi(); register(pi as unknown as ExtensionAPI);
  try { await run(pi, requests, state); }
  finally {
    if (old.url === undefined) delete process.env.PI_COFFEE_MISHU_URL; else process.env.PI_COFFEE_MISHU_URL = old.url;
    if (old.token === undefined) delete process.env.PI_COFFEE_MISHU_TOKEN; else process.env.PI_COFFEE_MISHU_TOKEN = old.token;
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
}
function ui(answers: Array<string | undefined>, confirmed = true) {
  const notifications: string[] = [];
  const selections: string[][] = [];
  return { hasUI: true, ui: {
    select: async (_title: string, options: string[]) => {
      selections.push(options);
      const answer = answers.shift();
      return answer === "target" ? options.find(label => label.includes(target.id)) : answer === "other" ? options.find(label => label.includes('target-2')) : answer === "done" ? options.find(label => label.startsWith("完成")) : answer === "info" ? options.find(label => label.startsWith("仅信息")) : answer === "execute" ? options.find(label => label.startsWith("允许")) : answer;
    },
    confirm: async () => confirmed,
    notify: (message: string) => notifications.push(message),
  }, notifications, selections };
}
test('repeated setup adds/removes targets without losing existing choices; cancellation does not commit',async()=>fixture(async(pi,requests,state)=>{
 const other={...target,id:'target-2',binding:'native-2',title:'New project'};
 Object.assign(state,{enabled:true,targets:[target],directory:[other],configuredTargets:[{...target,title:'Renamed existing project'}]});
 const cancelled=ui(['other','done','info'],false);await pi.commands.get('mishu-setup').handler('',cancelled);
 assert.deepEqual(state.targets,[target]);assert.equal(requests.filter(r=>r.action==='setup').length,0);
 assert.match(cancelled.selections[0].find(label=>label.includes(target.id))!,/^✓.*Renamed existing project/);
 const added=ui(['other','done','info']);await pi.commands.get('mishu-setup').handler('',added);
 assert.deepEqual(state.targets,[{id:target.id,binding:target.binding},{id:other.id,binding:other.binding}]);
 state.configuredTargets=[target,other];
 const removed=ui(['target','done','info']);await pi.commands.get('mishu-setup').handler('',removed);
 assert.deepEqual(state.targets,[{id:other.id,binding:other.binding}]);
}));
test('secretary status retains committed tracking counts and observation failures',async()=>fixture(async(pi,_requests,state)=>{
 const tracking={watching:2,replies:3,uncertain:4,error:'Observation persistence failed; last facts retained'};
 Object.assign(state,{enabled:true,targets:[target],tracking});
 const command=ui([]);await pi.commands.get('mishu').handler('',command);
 assert.match(command.notifications.at(-1)!,/跟进：等待 2，已有回信 3，待核实 4/);
 assert.match(command.notifications.at(-1)!,/Observation persistence failed/);
 const status=await pi.tools.get('mishu').execute('call',{action:'status'});
 assert.deepEqual(JSON.parse(status.content[0].text).tracking,tracking);
}));
test('an explicitly empty retained set never silently selects a replaced binding',async()=>fixture(async(pi,requests,state)=>{
 Object.assign(state,{enabled:true,targets:[target],directory:[{...target,binding:'replacement'}],configuredTargets:[]});
 const cancelled=ui([undefined]);await pi.commands.get('mishu-setup').handler('',cancelled);
 assert.match(cancelled.selections[0][0],/^○/);assert.equal(requests.filter(r=>r.action==='setup').length,0);
}));
test("setup is explicit UI only: cancellation and no UI never enable; model cannot call setup", async () => fixture(async (pi, requests, state) => {
  assert.deepEqual([...pi.tools.keys()], ["mishu"]);
  await pi.commands.get("mishu-setup").handler("", ui([undefined]));
  await pi.commands.get("mishu-setup").handler("", { hasUI: false, ui: ui([]).ui });
  assert.equal(state.enabled, false);
  const response = await pi.tools.get("mishu").execute("call", { action: "setup" });
  assert.equal(response.isError, true);
  assert.equal(requests.some(body => body.action === "setup"), false);
}));
test("explicit target, mode and confirmation persist exact native binding; revocation blocks subsequent sends", async () => fixture(async (pi, requests, state) => {
  await pi.commands.get("mishu-setup").handler("", ui(["target", "done", "execute"], false));
  assert.equal(state.enabled, false);
  const setupUi = ui(["target", "done", "execute"]);
  await pi.commands.get("mishu-setup").handler("", setupUi);
  assert.match(setupUi.notifications.at(-1)!, /MISHU 已启用，可联系 1 个对话/);
  assert.match(setupUi.notifications.at(-1)!, /模式：允许授权执行/);
  assert.match(setupUi.notifications.at(-1)!, /Build/);
  assert.doesNotMatch(setupUi.notifications.at(-1)!, /native-v1|binding|[{}]/);
  assert.match(setupUi.selections[0][0], /example.*Build.*target-1/);
  assert.equal(state.enabled, true);
  assert.deepEqual(state.targets, [{ id: target.id, binding: target.binding }]);
  assert.equal(state.allowInstructions, true);
  const tool = pi.tools.get("mishu");
  const send = { action: "send", targetId: target.id, binding: target.binding, messageId: "msg-1", kind: "authorized-execution", text: "Run the approved check", authorizationQuote: "user-turn-1" };
  assert.equal((await tool.execute("call", { ...send, authorizationQuote: undefined })).isError, true);
  assert.equal((await tool.execute("call", send)).isError, undefined);
  assert.deepEqual(requests.find(body => body.action === "send"), legacy(send), "a Host without manager support receives the v1 authorizationRef");
  const inbox = await tool.execute("call", { action: "inbox" });
  assert.match(inbox.content[0].text, /settled/);
  state.targets = [target];
  const statusUi = ui([]);
  await pi.commands.get("mishu").handler("", statusUi);
  assert.match(statusUi.notifications.at(-1)!, /MISHU 已启用.*1 个对话/);
  assert.match(statusUi.notifications.at(-1)!, /Build/);
  assert.doesNotMatch(statusUi.notifications.at(-1)!, /native-v1|binding|[{}]/);
  assert.equal(JSON.parse((await tool.execute("call", { action: "status" })).content[0].text).targets[0].binding, target.binding);
  const disabledUi = ui([]);
  await pi.commands.get("mishu-disable").handler("", disabledUi);
  assert.equal(disabledUi.notifications.at(-1), "MISHU 已关闭。");
  await pi.commands.get("mishu").handler("", disabledUi);
  assert.match(disabledUi.notifications.at(-1)!, /MISHU 已关闭/);
  assert.equal((await tool.execute("call", send)).isError, true);
  assert.equal(requests.filter(body => body.action === "send").length, 1);
}));
test("identity reflects selected status without system instructions; tools require enablement", async () => fixture(async (pi, _requests, state) => {
  const hook = pi.handlers.get("before_agent_start")!;
  assert.equal(await hook({ systemPrompt: "BASE" }), undefined);
  state.enabled = true;
  assert.equal(await hook({ systemPrompt: "BASE" }), undefined);
  const context = pi.handlers.get("context")!;
  const message = { role: "user", content: "Hello", timestamp: 1 };
  const active = await context({ messages: [message] });
  assert.match(active.messages[1].content, /你是 MISHU.*秘书/);
  assert.match(active.messages[1].content, /协调已启用/);
  assert.match(active.messages[1].content, /仅信息通知/);
  assert.equal(active.messages[1].display, false);
  assert.deepEqual(active.messages[0], message);
  state.allowInstructions = true;
  assert.match((await context({ messages: active.messages })).messages[1].content, /每次执行仍需要用户/);
  const provider = pi.handlers.get("before_provider_request")!;
  pi.active = ["read"];
  await provider({ payload: { input: [], tools: [] } });
  assert.deepEqual(pi.active, ["read", "mishu"]);
  state.enabled = false;
  await provider({ payload: { input: [], tools: [] } });
  assert.deepEqual(pi.active, ["read"]);
  const disabled = await context({ messages: active.messages });
  assert.equal(disabled.messages.length, 2);
  assert.match(disabled.messages[1].content, /尚未启用/);
  assert.doesNotMatch(disabled.messages[1].content, /协调已启用/);
  state.selected = false;
  assert.deepEqual((await context({ messages: disabled.messages })).messages, [message]);
}));

test("an unperformed announcement gets one continuation; questions, aborts and disabled coordination never do", async () => fixture(async (pi, _requests, state) => {
  state.enabled = true; state.targets = [target];
  const start = pi.handlers.get("before_agent_start")!, settle = pi.handlers.get("agent_before_settle")!;
  const context = ui([]), event = (text: string, outcome = "completed") => ({ outcome, continue: false, context: { contextMessages: [{ role: "assistant", stopReason: "stop", content: [{ type: "text", text }] }] } });
  await start({});
  const first = await settle(event("我先帮你联系已选对话。"), context);
  assert.equal(first.continue, true);
  assert.equal(first.entries.length, 1);
  assert.doesNotMatch(first.entries[0].content, /授权执行|authorizationRef|native-v1/);
  const current = await pi.handlers.get("context")!({ messages: [{ role: "custom", customType: first.entries[0].customType, content: first.entries[0].content }] });
  assert.equal(current.messages.length, 1);
  assert.match(current.messages[0].content, /本轮执行检查/);
  assert.equal(await settle(event("我先帮你联系已选对话。"), context), undefined);
  assert.match(context.notifications.at(-1)!, /尚未完成/);
  for (const text of ["你好，老板。", "需要我联系对方吗？", "我不能联系，缺少授权。", "如果你确认，我就联系。"])
    assert.equal(await settle(event(text), context), undefined);
  await start({});
  assert.equal(await settle(event("我先帮你联系已选对话。", "aborted"), context), undefined);
  state.enabled = false;
  assert.equal(await settle(event("我先帮你联系已选对话。"), context), undefined);
  state.enabled = true;
  await pi.tools.get("mishu").execute("checked", { action: "status" });
  assert.equal(await settle(event("我先帮你核对状态。"), context), undefined, "actual tools must not be automatically replayed");
}));


test("information-only setup rejects execution, stale binding and oversized text before delivery", async () => fixture(async (pi, requests, state) => {
  state.directory = [{ ...target, title: target.id }];
  const setupUi = ui(["target", "done", "info"]);
  await pi.commands.get("mishu-setup").handler("", setupUi);
  assert.equal(setupUi.selections[0][0].split(target.id).length - 1, 1);
  assert.match(setupUi.selections[0][0], /example/);
  assert.match(setupUi.notifications.at(-1)!, /模式：仅信息通知/);
  assert.doesNotMatch(setupUi.notifications.at(-1)!, /native-v1|binding|[{}]/);
  assert.equal(state.allowInstructions, false);
  const send = { action: "send", targetId: target.id, binding: target.binding, messageId: "msg-info", kind: "information-only", text: "Progress update" };
  const tool = pi.tools.get("mishu");
  for (const bad of [{ ...send, kind: "authorized-execution", authorizationQuote: "user-turn" }, { ...send, binding: "replaced-native-session" }, { ...send, text: "x".repeat(4001) }]) {
    assert.equal((await tool.execute("call", bad)).isError, true);
  }
  assert.equal(requests.some(body => body.action === "send"), false);
  assert.equal((await tool.execute("call", send)).isError, undefined);
  state.selected = false;
  assert.equal((await tool.execute("call", send)).isError, true);
  assert.equal(requests.filter(body => body.action === "send").length, 1);
}));


test("inbox waits briefly for this request's delivery, never resends and respects cancellation/revocation", async () => fixture(async (pi, requests, state) => {
  state.enabled = true; state.targets = [target];
  const tool = pi.tools.get("mishu"), start = pi.handlers.get("before_agent_start")!;
  const send = { action: "send", targetId: target.id, binding: target.binding, messageId: "msg-wait", kind: "information-only", text: "Report known synthetic status" };
  await start({});
  state.inbox = () => [{ messageId: "msg-wait", state: state.inboxReads > 1 ? "settled" : "running", ...(state.inboxReads > 1 ? { result: "LATE_REPLY_OK" } : {}) }];
  await tool.execute("send", send);
  const reply = await tool.execute("inbox", { action: "inbox" });
  assert.match(reply.content[0].text, /LATE_REPLY_OK/, "a quick delayed reply should arrive within the original user request");
  assert.equal(requests.filter(r => r.action === "send").length, 1);
  await start({}); state.inboxReads = 0; state.inbox = () => [{ messageId: "msg-wait", state: "running" }];
  await tool.execute("send", send);
  const abort = new AbortController(); setTimeout(() => abort.abort(), 50);
  const cancelled = await tool.execute("inbox", { action: "inbox" }, abort.signal);
  assert.equal(cancelled.isError, true);
  assert.equal(state.inboxReads, 1, "cancelled waits stop before polling again");
  await start({}); await tool.execute("send", send); state.inboxReads = 0;
  state.inbox = () => { state.enabled = false; return [{ messageId: "msg-wait", state: "running" }]; };
  const revoked = await tool.execute("inbox", { action: "inbox" });
  assert.equal(revoked.isError, true);
  assert.equal(state.inboxReads, 1, "authorization must be rechecked before every additional poll");
  state.enabled = true; await start({}); state.inboxReads = 0;
  state.inbox = () => [{ messageId: "msg-wait", state: "running" }];
  const old = await tool.execute("inbox", { action: "inbox" });
  assert.match(old.content[0].text, /running/);
  assert.equal(state.inboxReads, 1, "older receipts alone never create a background wait");
}));


test("inbox uses one shared deadline and returns pending honestly instead of extending waits", async () => fixture(async (pi, requests, state) => {
  state.enabled = true; state.targets = [target];
  const tool = pi.tools.get("mishu"), start = pi.handlers.get("before_agent_start")!;
  await start({});
  const realNow = Date.now, origin = realNow(); let clock = origin;
  Date.now = () => clock;
  try {
    state.inbox = () => { if (state.inboxReads > 1) clock = origin + 13000; return [{ messageId: "msg-budget", state: "running" }]; };
    await tool.execute("send", { action: "send", targetId: target.id, binding: target.binding, messageId: "msg-budget", kind: "information-only", text: "Known status only" });
    const first = await tool.execute("inbox", { action: "inbox" });
    assert.equal(JSON.parse(first.content[0].text).messages[0].state, "running");
    assert.equal(state.inboxReads, 2);
    await tool.execute("inbox-again", { action: "inbox" });
    assert.equal(state.inboxReads, 3, "a second call cannot extend the spent request budget");
    assert.equal(requests.filter(r => r.action === "send").length, 1);
  } finally { Date.now = realNow; }
}));

test('task details warn that bounded native evidence may omit the end of a reply',async()=>fixture(async(pi,requests,state)=>{
 const task={taskId:'task-clip',targetId:target.id,binding:target.binding,revision:2,purpose:'Long reply',scope:'One run',summary:'Known facts',nextStep:'Review',workState:'recorded',observation:'reply-available',fact:{text:'Bounded excerpt',latestReply:'Bounded excerpt',truncated:true,latestReplyTruncated:true}};
 Object.assign(state,{enabled:true,targets:[target],tasksResponse:{tasks:[task],task,nextOffset:null}});
 const context=ui([]);let selection=0,detail='';
 context.ui.select=async(title,options)=>{if(++selection===1)return options[0];detail=title;return undefined;};
 await pi.commands.get('mishu-tasks').handler('',context);
 assert.match(detail,/回信已截断/);assert.match(detail,/可能遗漏尾部/);assert.match(detail,/原生对话/);
 assert.equal(requests.some(r=>r.action==='send'),false);
}));
test('task brief tools preserve stable identity and the task browser cancels without writing',async()=>fixture(async(pi,requests,state)=>{
 Object.assign(state,{enabled:true,targets:[target]});
 const tool=pi.tools.get('mishu');
 const args={action:'tasks',operation:'register',operationId:'brief-1',targetId:target.id,binding:target.binding,purpose:'Check build',scope:'fixture',summary:'Pending evidence',nextStep:'Read results'};
 const result=await tool.execute('record',args);assert.notEqual(result.isError,true);
 assert.deepEqual(requests.find(r=>r.action==='tasks'),{...args,version:1});
 const browser=pi.commands.get('mishu-tasks');assert.ok(browser);
 await browser.handler('',ui([undefined]));
 assert.equal(requests.filter(r=>r.action==='tasks'&&r.operation!=='list').length,1);
}));


test('task browser edits the selected revision, cancel leaves it unchanged, and stop never sends to target',async()=>fixture(async(pi,requests,state)=>{
 const task={taskId:'task-1',revision:7,purpose:'Synthetic brief',scope:'fixture',summary:'Original',nextStep:'Inspect',workState:'recorded'};
 Object.assign(state,{enabled:true,targets:[target],tasksResponse:{tasks:[task],task,nextOffset:null}});
 const context=ui([]);let selection=0;
 context.ui.select=async(_title,options)=>{selection++;return selection===1?options[0]:selection===2?'纠正摘要':undefined;};
 Object.assign(context.ui,{input:async()=>undefined});await pi.commands.get('mishu-tasks').handler('',context);
 assert.equal(requests.filter(r=>r.action==='tasks'&&r.operation==='update').length,0);
 selection=0;Object.assign(context.ui,{input:async()=>'Corrected'});await pi.commands.get('mishu-tasks').handler('',context);
 const saved=requests.find(r=>r.operation==='update');assert.equal(saved.expectedRevision,7);assert.equal(saved.summary,'Corrected');assert.ok(saved.operationId);
 selection=0;context.ui.select=async(_title,options)=>{selection++;return selection===1?options[0]:selection===2?'停止记录（不终止目标工作）':undefined;};
 await pi.commands.get('mishu-tasks').handler('',context);
 assert.equal(requests.filter(r=>r.operation==='stop').length,1);assert.equal(requests.some(r=>r.action==='send'),false);
}));

test('observation passes exact run identity and task browser shows late facts without sending',async()=>fixture(async(pi,requests,state)=>{
 const task={taskId:'task-1',targetId:target.id,binding:target.binding,revision:4,purpose:'Observe synthetic work',scope:'One run',summary:'Pending',nextStep:'Read',workState:'recorded',observation:'not-started'};
 Object.assign(state,{enabled:true,targets:[target],configuredTargets:[{...target,engine:'pi',observation:{supported:true,freshness:'current',runId:'run-1',capabilities:{online:'supported',restartRecovery:'supported',passiveHistory:'supported',detachedWriters:'unknown'}}}],tasksResponse:{tasks:[task],task,nextOffset:null}});
 const context=ui([]);let step=0;context.ui.select=async(_title,options)=>++step===1?options[0]:step===2?'观察当前工作':undefined;
 await pi.commands.get('mishu-tasks').handler('',context);
 const admitted=requests.find(r=>r.operation==='observe');assert.equal(admitted.runId,'run-1');assert.equal(admitted.expectedRevision,4);assert.equal(admitted.taskId,task.taskId);
 Object.assign(task,{observation:'reply-available',obligation:{runId:'run-1'},fact:{text:'LATE_REPLY'}});step=0;let details='';
 context.ui.select=async(title,options)=>{step++;if(step===2){details=title;assert.equal(options.includes('观察当前工作'),false);return undefined;}return options[0];};
 await pi.commands.get('mishu-tasks').handler('',context);assert.match(details,/LATE_REPLY/);assert.match(details,/已有回信/);assert.match(details,/待验收/);assert.equal(requests.some(r=>r.action==='send'),false);
 const direct=await pi.tools.get('mishu').execute('observe',{action:'tasks',operation:'observe',operationId:'same-intent',taskId:'task-1',expectedRevision:4,runId:'run-1'});assert.notEqual(direct.isError,true);assert.equal(requests.at(-1).runId,'run-1');
}));

test('register resolves omitted mechanical binding only for a unique exact configured target',async()=>fixture(async(pi,requests,state)=>{
 Object.assign(state,{enabled:true,targets:[target]});
 const args={action:'tasks',operation:'register',operationId:'natural-request',targetId:target.id,purpose:'Build',scope:'Observe existing work',summary:'Awaiting result',nextStep:'Read result'};
 const result=await pi.tools.get('mishu').execute('register',args);assert.notEqual(result.isError,true);
 assert.deepEqual(requests.find(r=>r.action==='tasks'),{...args,version:1,binding:target.binding});
 const count=requests.filter(r=>r.action==='tasks').length;
 for(const input of [{...args,binding:'stale-binding'},{...args,binding:''},{...args,targetId:'same-title-but-not-selected'}]){
  const rejected=await pi.tools.get('mishu').execute('rejected',input);assert.equal(rejected.isError,true);
 }
 state.targets=[target,{...target,binding:'ambiguous'}];assert.equal((await pi.tools.get('mishu').execute('ambiguous',args)).isError,true);
 assert.equal(requests.filter(r=>r.action==='tasks').length,count);
}));

test('task validation gives actionable field errors and retains the caller operation identity',async()=>fixture(async(pi,requests,state)=>{
 Object.assign(state,{enabled:true,targets:[target]});
 const args={action:'tasks',operation:'register',operationId:'stable-task',targetId:target.id,purpose:'Build',scope:'Observe',summary:'Waiting'};
 const missing=await pi.tools.get('mishu').execute('missing',args);assert.equal(missing.isError,true);assert.match(missing.content[0].text,/nextStep/);assert.equal(requests.some(r=>r.action==='tasks'),false);
 const repaired=await pi.tools.get('mishu').execute('repaired',{...args,nextStep:'Inspect'});assert.notEqual(repaired.isError,true);assert.equal(requests.find(r=>r.action==='tasks').operationId,'stable-task');
}));


test('task Host failures expose only known actionable hints, never raw secret or path details',async()=>fixture(async(pi,requests,state)=>{
 Object.assign(state,{enabled:true,targets:[target],tasksError:'Task revision conflict; reload before editing'});
 const args={action:'tasks',operation:'update',operationId:'same-update',taskId:'task-1',expectedRevision:1,summary:'Corrected'};
 const conflict=await pi.tools.get('mishu').execute('conflict',args);assert.equal(conflict.isError,true);assert.match(conflict.content[0].text,/tasks\/get/);assert.doesNotMatch(conflict.content[0].text,/setup/);
 state.tasksError='Synthetic rejected /private/path token=synthetic-secret-marker';const hidden=await pi.tools.get('mishu').execute('hidden',args);assert.equal(hidden.isError,true);assert.doesNotMatch(hidden.content[0].text,/private|synthetic-secret-marker/);
 assert.equal(requests.filter(r=>r.action==='tasks').length,2);
}));

test('task dispatch forwards exact phase and original assignment while preserving legacy send',async()=>fixture(async(pi,requests,state)=>{
 Object.assign(state,{enabled:true,allowInstructions:true,targets:[target],tasksResponse:{assignment:{id:'assignment-1',messageId:'original-message',state:'accepted'}}});
 const tool=pi.tools.get('mishu'),args={action:'tasks',operation:'dispatch',taskId:'task-1',expectedRevision:4,messageId:'changed-model-id',text:'Perform authorized check',authorizationQuote:'User explicitly requested diagnosis'};
 assert.equal((await tool.execute('dispatch',args)).isError,undefined);
 assert.deepEqual(requests.find(r=>r.action==='tasks'),legacy({...args,version:1}));
 state.allowInstructions=false;
 assert.equal((await tool.execute('denied',{...args,messageId:'new'})).isError,true);
 assert.equal(requests.filter(r=>r.action==='tasks').length,1);
}));

test('Host reporting origin narrows transient identity and suppresses action continuation',async()=>fixture(async(pi,_requests,state)=>{
 Object.assign(state,{enabled:true,allowInstructions:true,targets:[target],origin:'task-report'});
 const result=await pi.handlers.get('context')!({messages:[]});
 assert.match(JSON.stringify(result),/所有工具调用都禁止/);
 assert.doesNotMatch(JSON.stringify(result),/直接用 authorized-execution/);assert.equal(pi.active.includes('mishu'),false);
 const continuation=await pi.handlers.get('agent_before_settle')!({outcome:'completed',context:{contextMessages:[{role:'assistant',stopReason:'stop',content:[{type:'text',text:'我先帮你联系对方。'}]}]}},ui([]));
 assert.equal(continuation,undefined);
 state.origin='user-intent';
 const ordinary=await pi.handlers.get('context')!({messages:[]});assert.match(JSON.stringify(ordinary),/直接用 authorized-execution/);assert.equal(pi.active.includes('mishu'),true);
}));

test('observe verifies redundant exact identities through a fresh scoped task read before Host admission',async()=>fixture(async(pi,requests,state)=>{
 const task={taskId:'task-1',targetId:target.id,binding:target.binding,revision:4};
 Object.assign(state,{enabled:true,targets:[target],tasksResponse:{task}});
 const args={action:'tasks',operation:'observe',operationId:'stable-observe',taskId:task.taskId,runId:'native-run-1',expectedRevision:4};
 const result=await pi.tools.get('mishu').execute('observe',{...args,targetId:target.id,binding:target.binding});assert.notEqual(result.isError,true);
 assert.deepEqual(requests.filter(r=>r.action==='tasks'),[{action:'tasks',version:1,operation:'get',taskId:task.taskId},{...args,version:1}]);
}));

for(const operation of ['get','update','stop'] as const)test(`${operation} uses the same exact saved-task identity proof without changing operation content`,async()=>fixture(async(pi,requests,state)=>{
 const task={taskId:'task-1',targetId:target.id,binding:target.binding,revision:4};
 Object.assign(state,{enabled:true,targets:[target],tasksResponse:{task}});
 const args={action:'tasks',operation,taskId:task.taskId,...(operation==='get'?{}:{operationId:'stable-'+operation,expectedRevision:4}),...(operation==='update'?{summary:'Correct only this task'}:{})};
 for(const extra of [{targetId:target.id},{binding:target.binding},{targetId:target.id,binding:target.binding}]){
  const before=requests.length,result=await pi.tools.get('mishu').execute(operation,{...args,...extra});assert.notEqual(result.isError,true);
  assert.deepEqual(requests.slice(before).filter(r=>r.action==='tasks'),[{action:'tasks',version:1,operation:'get',taskId:task.taskId},{...args,version:1}]);
 }
}));

test('saved-task normalization rejects conflicting, stale, empty and unknown identities and report origin for every operation',async()=>fixture(async(pi,requests,state)=>{
 const task={taskId:'task-1',targetId:target.id,binding:target.binding,revision:4};
 const inputs=[{operation:'get'},{operation:'observe',operationId:'observe-1',expectedRevision:4,runId:'exact-run'},{operation:'update',operationId:'update-1',expectedRevision:4,summary:'Correction'},{operation:'stop',operationId:'stop-1',expectedRevision:4},{operation:'dispatch',expectedRevision:4,messageId:'message-1',text:'Approved work',authorizationQuote:'Explicit user instruction'}];
 for(const input of inputs){
  Object.assign(state,{enabled:true,allowInstructions:true,origin:'user-intent',targets:[target],tasksResponse:{task},tasksError:undefined});
  const args={action:'tasks',taskId:task.taskId,...input},forbidden=()=>requests.some(r=>r.action==='tasks'&&r.operation!=='get'||r.action==='send'||r.action==='setup');
  for(const extra of [{targetId:''},{targetId:'different-target'},{binding:''},{binding:'stale-binding'},{unknownField:'private-marker'},{sourceId:'other-secretary'}]){
   requests.length=0;const result=await pi.tools.get('mishu').execute('reject',{...args,...extra});assert.equal(result.isError,true);assert.match(result.content[0].text,new RegExp('tasks/'+input.operation));assert.doesNotMatch(result.content[0].text,/private-marker/);assert.equal(forbidden(),false);
  }
  for(const contacts of [[],[target,{...target,binding:'ambiguous'}],[{...target,binding:'changed-configured-binding'}]]){
   state.targets=contacts;requests.length=0;assert.equal((await pi.tools.get('mishu').execute('stale',{...args,targetId:target.id,binding:target.binding})).isError,true);assert.equal(forbidden(),false);
  }
  state.targets=[target];state.tasksResponse={task:{...task,binding:'changed-task-binding'}};assert.equal((await pi.tools.get('mishu').execute('changed-task',{...args,targetId:target.id})).isError,true);
  state.tasksResponse={task:{...task,taskId:'other-task'}};assert.equal((await pi.tools.get('mishu').execute('wrong-task',{...args,binding:target.binding})).isError,true);
  state.origin='task-report';requests.length=0;assert.equal((await pi.tools.get('mishu').execute('report',{...args,targetId:target.id})).isError,true);assert.equal(requests.some(r=>r.action==='tasks'),false);
 }
}));

test('dispatch removes only exact redundant authorized task identities before strict Host admission',async()=>fixture(async(pi,requests,state)=>{
 const task={taskId:'task-1',targetId:target.id,binding:target.binding,revision:4};
 Object.assign(state,{enabled:true,allowInstructions:true,targets:[target],tasksResponse:{task,assignment:{id:'assignment-1',messageId:'msg-1',state:'accepted'}}});
 const args={action:'tasks',operation:'dispatch',taskId:task.taskId,expectedRevision:4,messageId:'msg-1',text:'Perform approved check',authorizationQuote:'User explicitly requested check'};
 for(const extra of [{targetId:target.id},{binding:target.binding},{targetId:target.id,binding:target.binding}]){
  const before=requests.length,result=await pi.tools.get('mishu').execute('dispatch',{...args,...extra});assert.notEqual(result.isError,true);
  assert.deepEqual(requests.slice(before).filter(r=>r.action==='tasks'),[{action:'tasks',version:1,operation:'get',taskId:task.taskId},legacy({...args,version:1})]);
 }
}));

test('dispatch rejects mismatched redundant identities and unknown fields without retargeting',async()=>fixture(async(pi,requests,state)=>{
 const task={taskId:'task-1',targetId:target.id,binding:target.binding,revision:4};
 Object.assign(state,{enabled:true,allowInstructions:true,targets:[target],tasksResponse:{task}});
 const args={action:'tasks',operation:'dispatch',taskId:task.taskId,expectedRevision:4,messageId:'original-id',text:'Perform approved check',authorizationQuote:'User requested check'};
 for(const extra of [{targetId:'different-target'},{targetId:''},{binding:'stale-binding'},{binding:''},{kind:'information-only'},{operationId:'unexpected-id'},{unknownField:'private-marker'}]){
  const result=await pi.tools.get('mishu').execute('reject',{...args,...extra});assert.equal(result.isError,true);assert.match(result.content[0].text,/tasks\/dispatch/);assert.doesNotMatch(result.content[0].text,/private-marker/);
 }
 assert.equal(requests.some(r=>r.operation==='dispatch'||r.action==='send'||r.action==='setup'),false);
 state.origin='task-report';const beforeReport=requests.length;assert.equal((await pi.tools.get('mishu').execute('report-origin',{...args,targetId:target.id})).isError,true);assert.equal(requests.slice(beforeReport).some(r=>r.action==='tasks'),false);state.origin='user-intent';
 state.targets=[target,{...target,binding:'other-native'}];assert.equal((await pi.tools.get('mishu').execute('ambiguous',{...args,targetId:target.id})).isError,true);
 state.targets=[];assert.equal((await pi.tools.get('mishu').execute('revoked',{...args,targetId:target.id})).isError,true);
 state.targets=[target];state.tasksResponse={task:{...task,taskId:'another-task'}};assert.equal((await pi.tools.get('mishu').execute('wrong-task',{...args,targetId:target.id})).isError,true);
 state.tasksError='Synthetic private /secret/path token=do-not-expose';const error=await pi.tools.get('mishu').execute('lookup-error',{...args,targetId:target.id});assert.equal(error.isError,true);assert.doesNotMatch(error.content[0].text,/secret\/path|do-not-expose/);
 assert.equal(requests.some(r=>r.operation==='dispatch'),false);
}));


test('event notifications are explicit and cancellation preserves settings',async()=>fixture(async(pi,requests,state)=>{
 state.enabled=true;state.targets=[target];
 for(const ctx of [ui(['取消']),ui(['开启事件提醒'],false),{hasUI:false,ui:ui([]).ui}])await pi.commands.get('mishu-notifications').handler('',ctx);
 assert.equal(requests.filter(r=>r.action==='notifications').length,0);
 await pi.commands.get('mishu-notifications').handler('',ui(['开启事件提醒']));
 assert.deepEqual(requests.filter(r=>r.action==='notifications'),[{action:'notifications',enabled:true}]);
 const result=await pi.tools.get('mishu').execute('untrusted',{action:'notifications',enabled:true});assert.equal(result.isError,true);
}));

test('status shows scoped backlog, bounded model budget and safe recovery without internal identifiers',async()=>fixture(async(pi,_requests,state)=>{
 Object.assign(state,{enabled:true,notifications:{enabled:true,capacity:20,maxAttempts:1,backlog:3,uncertain:1,remainingWakes:0,limits:{wakesPerWindow:12,foregroundBurst:3},error:'本小时自动汇报预算已用完',recovery:'/mishu-tasks 查看事实；/mishu-report 整理尚未投递的结果'}});
 const ctx=ui([]);await pi.commands.get('mishu').handler('',ctx);
 assert.match(ctx.notifications.at(-1)!,/积压 3.*待核实 1/);assert.match(ctx.notifications.at(-1)!,/剩余 0\/12/);assert.match(ctx.notifications.at(-1)!,/mishu-tasks/);
}));

test('observation receipt ends foreground waiting with truthful reminder guidance, both off and on',async()=>fixture(async(pi,requests,state)=>{
 for(const enabled of [false,true]){
  Object.assign(state,{enabled:true,targets:[target],notifications:{enabled},tasksResponse:{task:{taskId:'task-1',obligation:{runId:'run-1'},observation:'watching'}}});
  const reply=await pi.tools.get('mishu').execute('observe',{action:'tasks',operation:'observe',operationId:'observe-'+enabled,taskId:'task-1',expectedRevision:1,runId:'run-1'});
  assert.equal(reply.isError,undefined);assert.equal(reply.details.followUp.notificationsEnabled,enabled);
  assert.match(reply.details.followUp.instruction,/结束本轮/);assert.match(reply.details.followUp.instruction,/不要.*轮询/);
  assert.match(reply.details.followUp.instruction,enabled?/Host.*自动汇报/:/mishu-notifications/);
  const settled=await pi.handlers.get('agent_before_settle')!({outcome:'completed',continue:false,messages:[{role:'assistant',content:[{type:'text',text:'我会继续跟进'}]}]},ui([]));
  assert.equal(settled,undefined);
 }
 assert.equal(requests.filter(r=>r.operation==='get'||r.operation==='list').length,0);
}));


test('history restoration requires an explicit UI selection and copies notes without setup authority',async()=>fixture(async(pi,requests,state)=>{
 state.historyResponse={tasks:[{taskId:'old-task',purpose:'Old task',scope:'Old scope',summary:'Old facts',nextStep:'Review',updatedAt:'2026-10-06'}],notes:[]};
 const cancelled=ui([undefined]);await pi.commands.get('mishu-history').handler('',cancelled);assert.equal(requests.filter(r=>r.action==='history'&&r.operation==='restore').length,0);
 const context=ui([]);context.ui.select=async(_title,options)=>options.find(v=>v.includes('Old task'));await pi.commands.get('mishu-history').handler('',context);
 const restores=requests.filter(r=>r.action==='history'&&r.operation==='restore');assert.equal(restores.length,1);assert.equal(restores[0].taskId,'old-task');assert.ok(restores[0].operationId);assert.equal(requests.filter(r=>['setup','notifications','send','tasks'].includes(r.action)).length,0);assert.equal(state.enabled,false);
 const headless=ui([]);headless.hasUI=false;await pi.commands.get('mishu-history').handler('',headless);assert.match(headless.notifications[0],/interactive/);
}));

test('committed reports never replace native waiting, incomplete or uncertain task state',async()=>fixture(async(pi,requests,state)=>{
 for(const [observation,label] of [['waiting','目标等待用户处理'],['incomplete','回信不完整'],['uncertain','观察结果不确定'],['watching','正在观察'],['reply-available','已有回信']]){
  const task={taskId:'task-1',targetId:target.id,binding:target.binding,revision:4,purpose:'Question task',scope:'One run',summary:'Known facts',nextStep:'Review',workState:'recorded',observation,notification:{state:'committed'},reports:[{state:'committed',automatic:true}]};
  Object.assign(state,{enabled:true,targets:[target],tasksResponse:{tasks:[task],task,nextOffset:null}});
  const titles:string[]=[],choices:string[][]=[];const context=ui([]);let count=0;context.ui.select=async(title,options)=>{titles.push(title);choices.push(options);return ++count===1?options[0]:undefined;};await pi.commands.get('mishu-tasks').handler('',context);
  assert.ok(choices[0][0].includes(label));assert.ok(titles[1].includes(label));assert.match(titles[1],/可靠汇报：已汇报（不等于已读或验收）/);assert.match(titles[1],/用户验收：待验收/);
  if(observation==='waiting')assert.doesNotMatch(choices[0][0],/已汇报，待用户验收/);
 }
}));

test('tracking diagnostics survive missing or invalid counters',async()=>fixture(async(pi,_requests,state)=>{
 Object.assign(state,{enabled:true,targets:[target],tracking:{error:'Observation persistence failed'}});
 const command=ui([]);await pi.commands.get('mishu').handler('',command);
 assert.match(command.notifications.at(-1)!,/跟进：计数不可用。Observation persistence failed/);
 assert.deepEqual(JSON.parse((await pi.tools.get('mishu').execute('s',{action:'status'})).content[0].text).tracking,{error:'Observation persistence failed'});
 (state as any).tracking={watching:-1,replies:0,uncertain:0};
 assert.match(JSON.parse((await pi.tools.get('mishu').execute('s',{action:'status'})).content[0].text).tracking.error,/计数缺失或无效/);
}));

test('clipped replies reach model guidance and headlines; completeness needs latestReplyTruncated only with a latestReply',async()=>fixture(async(pi,_requests,state)=>{
 assert.match(pi.tools.get('mishu').description,/latestReplyTruncated[\s\S]*必须明确说明回信已截断/);
 const base={taskId:'task-c',targetId:target.id,binding:target.binding,revision:1,purpose:'Clip',scope:'s',summary:'s',nextStep:'n',workState:'recorded',observation:'reply-available'};
 const detail=async(fact:any)=>{const task={...base,fact};Object.assign(state,{enabled:true,targets:[target],tasksResponse:{tasks:[task],task,nextOffset:null}});
  const context=ui([]);const titles:string[]=[],first:string[]=[];let n=0;context.ui.select=async(title,options)=>{titles.push(title);if(++n===1){first.push(options[0]);return options[0];}return undefined;};
  await pi.commands.get('mishu-tasks').handler('',context);return {headline:first[0],detail:titles[1]};};
 const clipped=await detail({text:'x',latestReply:'x',truncated:false,latestReplyTruncated:true});
 assert.match(clipped.headline,/回信已截断/);assert.match(clipped.detail,/回信已截断，可能遗漏尾部/);
 const noLatest=await detail({text:'x',truncated:false});
 assert.doesNotMatch(noLatest.detail,/未验证|已截断/);
 const missingLatestFlag=await detail({text:'x',latestReply:'x',truncated:false});
 assert.match(missingLatestFlag.detail,/完整性未验证/);
}));

test('history keeps notes from every page and stops on non-advancing pagination without restoring',async()=>fixture(async(pi,requests,state)=>{
 let reads=0;
 Object.defineProperty(state,'historyResponse',{configurable:true,get:()=>++reads===1?{tasks:[{taskId:'h1',purpose:'Old one'}],notes:[{noteId:'n1',purpose:'Restored note'}],nextOffset:50}:{tasks:[{taskId:'h2',purpose:'Old two'}],notes:[],nextOffset:null}});
 let options:string[]=[];const context=ui([]);context.ui.select=async(_t,o)=>{options=o;return undefined;};
 await pi.commands.get('mishu-history').handler('',context);
 assert.ok(options.some(o=>o.includes('Restored note')));assert.ok(options.some(o=>o.includes('Old two')));
 reads=0;Object.defineProperty(state,'historyResponse',{configurable:true,get:()=>{reads++;return {tasks:[],notes:[],nextOffset:0};}});
 const stuck=ui([]);await pi.commands.get('mishu-history').handler('',stuck);
 assert.match(stuck.notifications.at(-1)!,/分页异常/);assert.equal(reads,1);
 assert.equal(requests.some(r=>r.action==='history'&&r.operation==='restore'),false);
}));

test('dispatch states follow the Host enum, including running, settled and unknown states',async()=>fixture(async(pi,_requests,state)=>{
 for(const [assignmentState,label] of [['running','目标正在执行派工'],['settled','派工运行已结束（不等于验收）'],['future-state','派工状态：future-state']]){
  const task={taskId:'task-d',purpose:'Dispatch',workState:'recorded',observation:'watching',assignment:{state:assignmentState}};
  Object.assign(state,{enabled:true,targets:[target],tasksResponse:{tasks:[task],nextOffset:null}});
  let first='';const context=ui([]);context.ui.select=async(_t,o)=>{first=o[0];return undefined;};
  await pi.commands.get('mishu-tasks').handler('',context);assert.ok(first.includes(label),first);
 }
}));

test('information-only setup refuses dispatch with a setup-specific explanation and no Host write',async()=>fixture(async(pi,requests,state)=>{
 Object.assign(state,{enabled:true,allowInstructions:false,targets:[target]});
 const result=await pi.tools.get('mishu').execute('d',{action:'tasks',operation:'dispatch',taskId:'task-1',expectedRevision:1,messageId:'m1',text:'Fix it',authorizationQuote:'User asked to fix'});
 assert.equal(result.isError,true);assert.match(result.content[0].text,/仅信息通知[\s\S]*\/mishu-setup/);
 assert.equal(requests.some(r=>r.action==='tasks'),false);
}));

test('task browser observation requires a current run on the re-read directory row',async()=>fixture(async(pi,requests,state)=>{
 const task={taskId:'task-o',targetId:target.id,binding:target.binding,revision:2,purpose:'Observe',scope:'s',summary:'s',nextStep:'n',workState:'recorded',observation:'not-started'};
 let directoryReads=0;const row=(freshness:string)=>[{...target,observation:{supported:true,freshness,runId:'run-1'}}];
 Object.assign(state,{enabled:true,targets:[target],tasksResponse:{tasks:[task],task,nextOffset:null}});
 Object.defineProperty(state,'configuredTargets',{configurable:true,get:()=>row(++directoryReads===1?'current':'stale')});
 const context=ui([]);let step=0;context.ui.select=async(_t,o)=>++step===1?o[0]:step===2?'观察当前工作':undefined;
 await pi.commands.get('mishu-tasks').handler('',context);
 assert.match(context.notifications.at(-1)!,/当前原生运行身份/);assert.equal(requests.some(r=>r.operation==='observe'),false);
}));

test('transient identity does not repeat the tool description',async()=>fixture(async(pi,_requests,state)=>{
 Object.assign(state,{enabled:true,allowInstructions:true,targets:[target]});
 const result=await pi.handlers.get('context')!({messages:[]});const identity=result.messages.at(-1).content as string;
 const description=pi.tools.get('mishu').description as string;
 assert.equal(identity.includes(description),false);assert.equal(identity.includes('tasks/register'),false);
 assert.ok(identity.length<description.length+2500,`identity ${identity.length} chars`);
}));
