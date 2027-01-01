//! One-time intervention proposal. Host owns authority, atomic reservation, delivery and receipts.
use crate::{adapter::Snapshot, Authority};

pub struct Grant<'a> {
    pub explicit: bool,
    pub message: &'a str,
    pub target: &'a str,
    pub plan: &'a str,
    pub plan_text: &'a str,
    pub problem: &'a str,
    pub binding: &'a str,
    pub generation: &'a str,
}
pub struct Stop<'a> {
    pub target: &'a str,
    pub plan: &'a str,
    pub problem: &'a str,
    pub native_approval: bool,
}
#[derive(Clone, Copy)]
pub enum Receipt {
    Never,
    Reserved,
    Sent,
    Unknown,
}
#[derive(Debug, PartialEq, Eq)]
pub enum Decision<'a> {
    Denied,
    Report,
    ReturnToUser,
    Attempt {
        target: &'a str,
        plan: &'a str,
        problem: &'a str,
        work: String,
    },
}
/// Host verifies stop and frozen authorization and atomically reserves before delivery.
/// A consumed or uncertain receipt is never retried, including after brain changes.
pub fn decide<'a>(
    authority: &Authority,
    snapshot: Snapshot<'_>,
    grant: Option<&Grant<'a>>,
    stop: &Stop<'_>,
    receipt: Receipt,
) -> Decision<'a> {
    if !crate::authorized(authority) {
        return Decision::Denied;
    }
    if stop.native_approval {
        return Decision::Report;
    }
    let Some(g) = grant else {
        return Decision::Report;
    };
    if !g.explicit
        || g.message.trim().is_empty()
        || g.message.len() > 512
        || g.target.trim().is_empty()
        || g.plan.trim().is_empty()
        || g.plan_text.trim().is_empty()
        || g.problem.trim().is_empty()
        || g.plan_text.len() > 4000
        || g.problem.len() > 600
        || g.binding.is_empty()
        || g.generation.is_empty()
        || g.binding != snapshot.binding
        || g.generation != snapshot.grant
        || g.target != stop.target
        || g.plan != stop.plan
        || g.problem != stop.problem
    {
        return Decision::Report;
    }
    if !matches!(receipt, Receipt::Never) {
        return Decision::ReturnToUser;
    }
    Decision::Attempt { target: g.target, plan: g.plan, problem: g.problem, work: format!("原计划：{}\n仅针对「{}」，核对上次失败和已做尝试，按原计划排除阻塞一次并验证结果。保留全部约束和验收条件，不得跳过验收，不得绕路，不得转派，不得再次重试。若仍受阻，停下说明原因并交回本人。", g.plan_text, g.problem) }
}
