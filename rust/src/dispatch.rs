//! Dispatch proposals. Host owns authentication, reservation, execution and receipts.
use crate::{adapter::Snapshot, Authority};

#[derive(Clone, Copy)]
pub struct Grant<'a> {
    pub message: &'a str,
    pub explicit: bool,
    pub target: &'a str,
    pub work: &'a str,
    pub goal: bool,
    pub binding: &'a str,
    pub generation: &'a str,
}
#[derive(Clone, Copy)]
pub enum Capability {
    Goal,
    SingleTurn,
}
#[derive(Clone, Copy)]
pub enum Delivery {
    Never,
    Reserved,
    Sent,
    Unknown,
}
#[derive(Debug, PartialEq, Eq)]
pub enum Proposal<'a> {
    Denied,
    Goal { target: &'a str, work: &'a str },
    Single { target: &'a str, work: &'a str },
}
/// Only an explicitly authorised, frozen Host grant is eligible. Host atomically
/// reserves the message and revalidates authority and snapshot before delivery.
pub fn propose<'a>(
    grant: &Grant<'a>,
    authority: &Authority,
    snapshot: Snapshot<'_>,
    bound_target: &str,
    capability: Capability,
    delivery: Delivery,
) -> Proposal<'a> {
    if !crate::authorized(authority)
        || !grant.explicit
        || grant.message.trim().is_empty()
        || grant.message.len() > 512
        || grant.binding.is_empty()
        || grant.generation.is_empty()
        || grant.binding != snapshot.binding
        || grant.generation != snapshot.grant
        || grant.target != bound_target
        || grant.target.trim().is_empty()
        || grant.work.trim().is_empty()
        || grant.work.len() > 12000
        || !matches!(delivery, Delivery::Never)
    {
        return Proposal::Denied;
    }
    match capability {
        Capability::Goal if grant.goal => Proposal::Goal {
            target: grant.target,
            work: grant.work,
        },
        _ => Proposal::Single {
            target: grant.target,
            work: grant.work,
        },
    }
}
