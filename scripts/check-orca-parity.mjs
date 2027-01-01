// Node >=22.19. Reads only two explicitly pinned upstream sources. No network or imports
// from a third-party checkout. Exercise upstream bodies, not a second handwritten oracle.
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {stripTypeScriptTypes} from 'node:module';
import assert from 'node:assert/strict';
import {activityTimeline,transcript} from '../src/orca-projection.ts';
const root=process.argv[2]; if(!root)throw Error('pass directory containing the two upstream .ts files');
function original(file,sha,a,b,params,values){
 const s=readFileSync(join(root,file),'utf8');assert.equal(createHash('sha256').update(s).digest('hex'),sha);
 const start=s.indexOf(a),end=s.indexOf(b,start);assert.ok(start>=0&&end>start);
 return Function(...params,'return ('+stripTypeScriptTypes(s.slice(start,end).trim().replace(/^export /,''))+')')(...values);
}
const priority=original('agent-session-handoff-context.ts','7eeeaac9f5250e1bb830c6582b4c493e087137bdba258eb220d2d613b3a3a0e8','function prioritizeConversation(','function selectToolEvidence(',
 ['isNativeChatOrcaCard','workerTranscriptBlockFallbacks','isWordlessProviderFrameBlock','withoutNativeChatVisualDirectiveLines'],[()=>false,()=>new Map(),()=>false,s=>s]);
const activity=original('bot-item-activity.ts','5da5419b8d03a7e7261cb3fbee4d69fef69878933c8eaff713bafedb79dc3bf9','export function botItemActivity(','/** The move a Waiting', ['eventEntries','botItemLinksOnePerChain'],[(_,e)=>e.map(x=>({...x,key:x.id})),links=>links]);
for(let mask=0;mask<256;mask++){
 const lines=Array.from({length:8},(_,i)=>({role:mask&(1<<i)?'user':'assistant',at:String(i),text:'visible '+i,queued:(i+mask)%7===0}));
 const upstream=priority(lines.map(l=>({...l,blocks:[{type:'text',text:l.text}]}))).slice(0,4).map(v=>v.messageIndex).sort((a,b)=>a-b);
 assert.deepEqual(transcript(lines,{budget:36000,per:8000,limit:4}).entries.map(e=>Number(e.at)),upstream);
 const events=[{id:'1',at:mask%5},{id:'2',at:(mask+2)%5}];
 const w={kind:'dispatch',ref:'x',startedAt:mask%3===0?null:mask%4,settledAt:mask%2===0?null:mask%7};
 const a=activity({links:[w]},events).map(e=>e.key);
 const b=activityTimeline(events.map(e=>({key:e.id,at:e.at,kind:'status'})),[{...w,state:'working',startedAt:w.startedAt??undefined,settledAt:w.settledAt??undefined}]).map(e=>e.key.slice(2));
 assert.deepEqual(b,a);
}
console.log('256 transcript + 256 activity fixtures match pinned upstream functions');
