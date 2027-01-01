//! Pure, fixed-size adapter of Orca's botItemActivity + prioritizeConversation.
//! Source map & deviations: docs/orca-projections.md. No imports, I/O, permissions or text.
//! The Node caller owns one instance, synchronously, and fills only scalar metadata.
#![cfg_attr(target_arch = "wasm32", no_std)]
#[cfg(target_arch = "wasm32")]
#[panic_handler]
fn panic(_: &core::panic::PanicInfo) -> ! { core::arch::wasm32::unreachable() }
const N: usize = 128;
#[repr(C)]
#[derive(Clone, Copy, Default)]
pub struct Row { pub tag:u32, pub flags:u32, pub seq:u32, pub units:u32 }
const ZERO: Row = Row{tag:0,flags:0,seq:0,units:0};
static mut ROWS: [Row; N] = [ZERO;N];
static mut ORDER: [u32; N] = [0;N];
#[no_mangle] pub extern "C" fn rows_ptr()->*mut Row { core::ptr::addr_of_mut!(ROWS).cast() }
#[no_mangle] pub extern "C" fn order_ptr()->*mut u32 { core::ptr::addr_of_mut!(ORDER).cast() }

// Indexes only. Caller removes already-carried/current message IDs, status dividers and
// out-of-scope rows before budgeting. tag=1 user, 2 assistant; flags=1 queued/unsent.
fn select(rows:&[Row], order:&mut [u32], budget:u32, per:u32, limit:usize)->usize {
    let mut priority=[3u8;N];
    let (mut first_user,mut last_user,mut last_assistant,mut previous)=(None,None,None,None);
    for (i,r) in rows.iter().enumerate() {
        if r.flags!=0 {continue}
        priority[i]=2;
        if r.tag==1 {
            first_user.get_or_insert(i);last_user=Some(i);priority[i]=1;
            if let Some((p,2))=previous {priority[p]=1}
        } else {last_assistant=Some(i);}
        previous=Some((i,r.tag));
    }
    for i in [first_user,last_user,last_assistant].into_iter().flatten() {priority[i]=0;}
    let (mut left,mut n)=(budget,0);
    'scan: for rank in 0..4 {
        for i in (0..rows.len()).rev().filter(|&i|priority[i]==rank) {
            if n==limit || left<256 {break 'scan}
            let cap=core::cmp::min(left,per)-2;
            let units=core::cmp::min(rows[i].units,cap);
            // n<=128, per<=8000; carry index and allowed UTF-16 units in one word.
            order[n]=(i as u32)<<16 | units; n+=1;left-=units+2;
        }
    }
    order[..n].sort_unstable_by_key(|v|*v>>16);n
}
#[no_mangle] pub extern "C" fn select_rows(n:u32,budget:u32,per:u32,limit:u32)->i32 {
    if n>N as u32 || limit>N as u32 || budget>36000 || !(256..=8000).contains(&per) {return -1}
    unsafe {
        let rows=core::slice::from_raw_parts(rows_ptr(),n as usize);
        if rows.iter().any(|r| !(1..=2).contains(&r.tag)||r.flags>1){return -1}
        select(rows,core::slice::from_raw_parts_mut(order_ptr(),N),budget,per,limit as usize) as i32
    }
}
// Incoming rows are own events first, then authoritative worker starts/finishes.
// Same timestamp preserves insertion order, exactly like upstream stable JS sort.
// seq:units contain high:low uint32 halves of a millisecond timestamp.
#[no_mangle] pub extern "C" fn timeline(n:u32)->i32 {
    if n>N as u32{return -1}
    unsafe {
        let rows=core::slice::from_raw_parts(rows_ptr(),n as usize);
        let out=core::slice::from_raw_parts_mut(order_ptr(),n as usize);
        for (i,k) in out.iter_mut().enumerate(){*k=i as u32}
        out.sort_unstable_by_key(|&i|(rows[i as usize].seq,rows[i as usize].units,i));n as i32
    }
}
// Result is advisory. Host must commit status, reason/cleared reason and event together.
// 0 no-op, 1 clear prior wait and emit, 2 bind new wait reason to this event, -1 missing reason.
#[no_mangle] pub extern "C" fn transition(same_state:u32,waiting:u32,has_reason:u32,same_reason:u32)->i32 {
    if waiting!=0 && has_reason==0 {-1} else if same_state!=0 && (waiting==0 || same_reason!=0){0}
    else if waiting!=0 {2} else {1}
}
// Running, missing version/row, changed evidence/revision/generation => always re-read.
#[no_mangle] pub extern "C" fn reuse_finished(finished:u32,version_present:u32,equal:u32)->u32 {
    (finished==1 && version_present==1 && equal==1) as u32
}
