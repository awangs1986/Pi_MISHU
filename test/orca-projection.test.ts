import test from "node:test";
import assert from "node:assert/strict";
import {activityTimeline,canKeepFinished,changeKind,excerpt,journalTimeline,receiptHandoff,transcript,type VisibleLine} from "../src/orca-projection.ts";
import {foregroundContext} from "../src/core.ts";
const row=(i:number,role:"user"|"assistant"="assistant"):VisibleLine=>({id:String(i),role,text:"内容"+i,at:String(i)});
test("Orca: dispatch starts/finishes interleave with events; ties preserve insertion order",()=>{
 const e=[{key:"a",at:3,kind:"commented"},{key:"b",at:1,kind:"linked note"}];
 const w={ref:"w",startedAt:1,settledAt:4,state:"failed",reason:"  stopped  "};
 const result=activityTimeline(e,[w,w]);
 assert.deepEqual(result.map(x=>x.key),["e:b","w:w:started","e:a","w:w:finished"]);
 assert.equal(result.at(-1)?.reason,"stopped");
 assert.equal(activityTimeline([],[{...w,report:"real report"}]).at(-1)?.reason,undefined);
 assert.deepEqual(activityTimeline([],[{ref:"q",state:"working"}]),[]);
});
test("Orca: original + last delivered exchange > middle conversation > queued; restore order",()=>{
 const lines=[row(0,"user"),row(1),row(2,"user"),row(3),row(4),row(5,"user"),{...row(6,"user"),queued:true}];
 const got=transcript(lines,{budget:36000,per:8000,limit:3});
 assert.deepEqual(got.entries.map(x=>x.at),["0","4","5"]);assert.equal(got.truncated,true);
 assert.deepEqual(transcript(lines,{budget:36000,per:8000,limit:4}).entries.map(x=>x.at),["0","2","4","5"]);
});
test("scope/restore boundary, current and carried IDs, preserve complete frozen constraints",()=>{
 const s={source:"s",target:"t",binding:"b",membership:3,revision:1,assignment:"a"};
 const rec={...s,original:"查看，不部署",work:"查看",restrictions:["不部署"]};
 const lines=[row(1,"user"),row(2),row(3),row(2),row(4,"user")];
 const result=receiptHandoff(s,rec,lines,"4",["2"]);
 assert.deepEqual(result?.entries.map(x=>x.at),["1","3"]);assert.deepEqual(result?.goal.restrictions,["不部署"]);
 assert.equal(receiptHandoff({...s,membership:4},rec,lines,"4",[]),undefined);
 assert.equal(receiptHandoff(s,{...rec,original:"x".repeat(12001)},lines,"4",[]),undefined);
});
test("journal page gaps/cursors remain independent from view order; no synthetic finished row",()=>{
 const events=[{seq:12,kind:"run.started",at:"2025-01-02T00:00:00Z"},{seq:14,kind:"approval.opened",at:"2025-01-01T00:00:00Z"}];
 assert.deepEqual(journalTimeline(events)?.map(x=>x.key),["e:14","e:12"]);
 assert.equal(journalTimeline([{seq:1,at:"bad",kind:"run.started"}]),undefined);
});
test("known pending -> waiting binds a reason; recovery clears; missing / changed version cannot be reused",()=>{
 assert.equal(changeKind("running","waiting","",""),-1);assert.equal(changeKind("running","waiting","","approval"),2);
 assert.equal(changeKind("waiting","waiting","approval","approval"),0);assert.equal(changeKind("waiting","working","approval",""),1);
 assert.equal(canKeepFinished(false,"rev","rev"),false);assert.equal(canKeepFinished(true,null,null),false);
 assert.equal(canKeepFinished(true,"rev","other"),false);assert.equal(canKeepFinished(true,"rev","rev"),true);
});
test("real foreground path invokes same selection only after scope check; no native identifiers",()=>{
 const status={schemaVersion:1,revision:1,enabled:true,selected:true,origin:"user-intent",targets:[{id:"target",title:"工作"}]};
 const xs=Array.from({length:9},(_,i)=>({...row(i,i===0?"user":"assistant"),id:"SECRET-"+i}));
 const reading={schemaVersion:1,revision:1,target:status.targets[0],entries:xs};
 const got=foregroundContext(status,"工作进度怎么样了",reading);
 // The command grammar uses the exact id and suffix documented by MISHU.
 const facts=foregroundContext(status,"target进度",reading);
 assert.ok([got,facts].some(p=>p.includes("内容0")),"test must reach real authorised lookup");
 assert.ok(!facts.includes("SECRET-"));
 assert.ok(!foregroundContext(status,"target进度",{...reading,revision:9}).includes("内容0"));
});
test("head/tail fit UTF-16 budget, full-window marker, emoji boundaries",()=>{
 for(let cap=256;cap<300;cap++){
  const v=excerpt("😀".repeat(300),cap);assert.ok(v.isWellFormed());assert.ok(v.length<=cap);assert.ok(v.includes("[…]"));
 }
});
