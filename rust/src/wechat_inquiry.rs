//! Paired inquiry. Host owns identity, target generations, facts and receipts.
use crate::{Authority, ContactState, Decision, Directory, Fact, InquiryResult};
pub struct Request<'a> {
    pub id: &'a str,
    pub text: &'a str,
    pub fresh: bool,
    pub binding_epoch: u64,
    pub target_epoch: u64,
}
pub struct Ticket {
    id: String,
    text: String,
    target: String,
    binding_epoch: u64,
    target_epoch: u64,
}
impl Ticket {
    pub fn target_id(&self) -> &str {
        &self.target
    }
}
pub enum Start {
    Read(Ticket),
    Clarify,
    Ignore,
}
pub enum Receipt {
    Never,
    Sent,
    Unknown,
}
pub enum Reply<'a> {
    Report(&'a str),
    Gap { ask_once: bool },
    Ignore,
}
pub fn begin(authority: &Authority, directory: Directory<'_>, request: &Request<'_>) -> Start {
    if !request.fresh
        || request.id.is_empty()
        || request.binding_epoch == 0
        || request.target_epoch == 0
        || !crate::authorized(authority)
    {
        return Start::Ignore;
    }
    match crate::begin(authority, directory, request.text) {
        Decision::Read(id) => Start::Read(Ticket {
            id: request.id.into(),
            text: request.text.into(),
            target: id.into(),
            binding_epoch: request.binding_epoch,
            target_epoch: request.target_epoch,
        }),
        Decision::Clarify => Start::Clarify,
    }
}
/// Host supplies current authorization, current target epoch, verified facts and receipt.
/// A ticket is a correlation record, not an authentication credential.
pub fn finish<'a>(
    authority: &Authority,
    ticket: &Ticket,
    current: &Request<'_>,
    directory: Directory<'_>,
    fact: Option<Fact<'a>>,
    state: ContactState,
    receipt: Receipt,
) -> Reply<'a> {
    if !crate::authorized(authority)
        || !current.fresh
        || ticket.id != current.id
        || ticket.text != current.text
        || ticket.binding_epoch != current.binding_epoch
        || ticket.target_epoch != current.target_epoch
        || !matches!(receipt, Receipt::Never)
    {
        return Reply::Ignore;
    }
    if !matches!(crate::begin(authority,directory,current.text),Decision::Read(id) if id==ticket.target)
    {
        return Reply::Ignore;
    }
    match crate::finish(authority, fact, None, state) {
        InquiryResult::Report(t) => Reply::Report(t),
        InquiryResult::Gap { ask_once } => Reply::Gap { ask_once },
        InquiryResult::Denied => Reply::Ignore,
    }
}
