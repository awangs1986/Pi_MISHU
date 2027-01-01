//! Read-only inquiry adapter. Host owns durable message identities, grants, reads and receipts.
use crate::{begin, finish, Authority, ContactState, Decision, Directory, Fact, InquiryResult};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Engine {
    Pi,
    RestrictedCodex,
}
#[derive(Clone, Copy)]
pub struct Snapshot<'a> {
    pub binding: &'a str,
    pub grant: &'a str,
}
#[derive(Debug)]
pub struct Request {
    engine: Engine,
    message: String,
    question: String,
    target: String,
    title: String,
    binding: String,
    grant: String,
}
impl Request {
    pub fn question(&self) -> &str {
        &self.question
    }
    pub fn target(&self) -> &str {
        &self.target
    }
    pub fn message(&self) -> &str {
        &self.message
    }
    pub fn engine(&self) -> Engine {
        self.engine
    }
    /// Host compares a replay with its durable frozen record before any effect.
    pub fn matches_message(&self, message: &str, question: &str) -> bool {
        self.message == message && self.question == question
    }
}
/// Freeze the original text and selected identity at admission. The host must persist
/// this immutable record and reject a reused message ID with different content.
pub fn enqueue(
    engine: Engine,
    message: &str,
    question: &str,
    authority: &Authority,
    directory: Directory<'_>,
    snapshot: Snapshot<'_>,
) -> Option<Request> {
    if message.is_empty()
        || message.len() > 512
        || snapshot.binding.is_empty()
        || snapshot.grant.is_empty()
    {
        return None;
    }
    let Decision::Read(id) = begin(
        authority,
        Directory {
            complete: directory.complete,
            targets: directory.targets,
        },
        question,
    ) else {
        return None;
    };
    let target = directory.targets.iter().find(|t| t.id == id)?;
    Some(Request {
        engine,
        message: message.into(),
        question: question.into(),
        target: id.into(),
        title: target.title.into(),
        binding: snapshot.binding.into(),
        grant: snapshot.grant.into(),
    })
}
/// Validate again at dequeue and projection. Snapshot generations must be issued by
/// the trusted host and change on rebinding, revocation and remove/re-add.
pub fn current(
    request: &Request,
    authority: &Authority,
    directory: Directory<'_>,
    snapshot: Snapshot<'_>,
) -> bool {
    if request.binding != snapshot.binding || request.grant != snapshot.grant {
        return false;
    }
    if !directory
        .targets
        .iter()
        .any(|t| t.id == request.target && t.title == request.title && t.selected)
    {
        return false;
    }
    matches!(begin(authority, directory, &request.question), Decision::Read(id) if id == request.target)
}
/// Current facts are supplied only after the host validates dequeue. The caller must
/// validate again atomically before delivering or reserving any information-only ask.
pub fn project<'a>(
    request: &Request,
    authority: &Authority,
    directory: Directory<'_>,
    snapshot: Snapshot<'_>,
    reply: Option<Fact<'a>>,
    work: Option<Fact<'a>>,
    contact: ContactState,
) -> InquiryResult<'a> {
    if !current(request, authority, directory, snapshot) {
        return InquiryResult::Denied;
    }
    finish(authority, reply, work, contact)
}
