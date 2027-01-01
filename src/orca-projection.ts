// Host supplies an already authorised slice. Rust sees only enums, lengths, times,
// and indexes; neither the model nor WASM can request reads or mutate state.
import { wasmHex } from "./orca-image.ts";
type Row = readonly [number,number,number,number];
interface Rules {
  memory:{buffer:ArrayBuffer}; rows_ptr():number; order_ptr():number;
  select_rows(n:number,budget:number,per:number,limit:number):number; timeline(n:number):number;
  transition(s:number,w:number,r:number,e:number):number;reuse_finished(f:number,v:number,e:number):number;
}
interface VM {Module:new (b:Uint8Array)=>unknown; Instance:new (m:unknown)=>{exports:Rules}}
let loaded: Rules | undefined;
function rules(): Rules {
  if (!loaded) {
    const vm=(globalThis as unknown as {WebAssembly:VM}).WebAssembly;
    const octets=Uint8Array.from(wasmHex.match(/../g)!,s=>parseInt(s,16));
    loaded=new vm.Instance(new vm.Module(octets)).exports;
  }
  return loaded;
}
function run(rows:Row[],fn:(m:Rules,n:number)=>number):number[] {
  if(rows.length>128)throw RangeError("bounded page required");
  const m=rules(), buf=new Uint32Array(m.memory.buffer,m.rows_ptr(),rows.length*4);
  rows.forEach((row,i)=>buf.set(row,i*4)); // one synchronous call, no callbacks from Wasm
  const n=fn(m,rows.length);
  if(n<0 || n>rows.length) throw Error("invalid projection");
  return Array.from(new Uint32Array(m.memory.buffer,m.order_ptr(),n));
}
export interface VisibleLine {id?:string;role:"user"|"assistant";text:string;at:string;queued?:boolean;unsent?:boolean;truncated?:boolean}
export function excerpt(text:string,cap:number):string {
  if(text.length<=cap)return text;
  const mark="[…]",free=Math.max(0,cap-mark.length);
  let h=Math.ceil(free/2),t=text.length-Math.floor(free/2);
  if(h>0 && /[\uD800-\uDBFF]/.test(text[h-1]))h--;
  if(t<text.length && /[\uDC00-\uDFFF]/.test(text[t]))t++;
  return text.slice(0,h)+mark+text.slice(t);
}
export function transcript(lines:readonly VisibleLine[], opts:{currentId?:string;carriedIds?:readonly string[];budget:number;per:number;limit:number}) {
  if(lines.length>128 || (opts.carriedIds?.length??0)>128 || ![opts.budget,opts.per,opts.limit].every(Number.isSafeInteger)
      || opts.budget<0 || opts.budget>36000 || opts.limit<0 || opts.limit>128 || opts.per<256 || opts.per>8000)throw RangeError("invalid read window");
  const seen=new Set(opts.carriedIds); if(opts.currentId)seen.add(opts.currentId);
  const kept=lines.filter(l=>{if(!l.text.trim())return false;if(!l.id)return true;if(seen.has(l.id))return false;seen.add(l.id);return true});
  const picks=run(kept.map(l=>[l.role==="user"?1:2,l.queued||l.unsent?1:0,0,l.text.length]),(r,n)=>r.select_rows(n,opts.budget,opts.per,opts.limit));
  let truncated=picks.length<kept.length;
  const entries=picks.map(v=>{const l=kept[v>>>16],cap=v&65535; truncated ||= !!l.truncated || cap<l.text.length;
    // Do not return native ids, routing fields or raw DTOs.
    return {role:l.role,at:l.at.slice(0,40),text:excerpt(l.text,cap),...(l.queued?{queued:true}:{}),...(l.unsent?{unsent:true}:{})};
  });
  return {entries,truncated};
}
type Receipt = {key:string;at:number;kind:string};
type Worker = {ref:string;startedAt?:number;settledAt?:number;state:string;reason?:string;report?:string};
export function activityTimeline(events:readonly Receipt[], workers:readonly Worker[]) {
  if(events.length+workers.length*2>128)throw RangeError("bounded activity page required");
  const seen=new Set<string>(), rows:{key:string;at:number;kind:string;reason?:string}[]=[];
  function add(key:string,at:number|undefined,kind:string,reason?:string) {
    if(at===undefined || !Number.isSafeInteger(at)||at<0||seen.has(key))return;
    seen.add(key);rows.push({key,at,kind,...(reason?{reason:reason.slice(0,256)}:{})});
  }
  for(const e of events)add("e:"+e.key,e.at,e.kind);
  for(const w of workers){
    add("w:"+w.ref+":started",w.startedAt,"started");
    const reason=!w.report?.trim() && (w.state==="failed"||w.state==="stopped")?w.reason?.trim():undefined;
    add("w:"+w.ref+":finished",w.settledAt,"finished",reason);
  }
  return run(rows.map(r=>[0,0,Math.floor(r.at/0x100000000),r.at>>>0]),(m,n)=>m.timeline(n)).map(i=>rows[i]);
}
// Keep the original Host event cursor (not a view position). No cross-task lifecycle
// pairing by conversation or proximity: if the receipt doesn't name a run, show an event.
export function journalTimeline(events:unknown):ReturnType<typeof activityTimeline>|undefined {
  if(!Array.isArray(events)||events.length>100)return;
  const entries:Receipt[]=[];
  for(const e of events) {
    if(!e||!Number.isSafeInteger(e.seq)||e.seq<1||typeof e.kind!=="string"||typeof e.at!=="string")return;
    const at=Date.parse(e.at);if(!Number.isSafeInteger(at)||at<0)return;
    entries.push({key:String(e.seq),at,kind:e.kind});
  }
  return activityTimeline(entries,[]);
}
// Host commits a proposed state + event inside its existing transaction. A removed
// grant is never revived; these helpers neither claim business success nor write.
export function changeKind(before:string,after:string,previousReason:string,reason:string) {
  return rules().transition(+(before===after),+(after==="waiting"),+!!reason.trim(),+(reason===previousReason));
}
export function canKeepFinished(finished:boolean,oldPrint:string|null,newPrint:string|null) {
  return rules().reuse_finished(+finished,+!!(oldPrint&&newPrint),+(oldPrint===newPrint))===1;
}

/** A trusted Host caller resolves this exact receipt inside its existing ACL transaction.
 * This helper selects display data; it is not an authentication mechanism or a new grant. */
export interface HandoffScope {source:string;target:string;binding:string;membership:number;revision:number;assignment:string}
export interface StoredAssignment extends HandoffScope {original:string;work:string;restrictions:readonly string[]}
export function receiptHandoff(scope:HandoffScope, receipt:StoredAssignment, history:readonly VisibleLine[], currentId:string, carriedIds:readonly string[]) {
  if (!scope.source||!scope.target||!scope.binding||!scope.assignment||!Number.isSafeInteger(scope.revision)||
      !Number.isSafeInteger(scope.membership)||scope.revision<0||scope.membership<0||
      scope.source!==receipt.source||scope.target!==receipt.target||scope.binding!==receipt.binding||
      scope.membership!==receipt.membership||scope.revision!==receipt.revision||scope.assignment!==receipt.assignment||
      !receipt.original.trim()||!receipt.work.trim()||!receipt.restrictions.every(x=>typeof x==="string"&&x.trim())||
      !currentId||history.length>128||history.some(l=>!l.id)||carriedIds.length>128)return;
  const goal={original:receipt.original,work:receipt.work,restrictions:[...receipt.restrictions]};
  const reserved=JSON.stringify(goal).length;
  if(reserved>12000)return; // never clip an instruction or drop a restriction to fit
  return {goal,...transcript(history,{currentId,carriedIds,budget:36000-reserved,per:8000,limit:128})};
}
