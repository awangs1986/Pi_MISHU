//! Bounded review decisions. Host authenticates, supplies current facts, and owns effects and receipts.
use crate::{Authority, ContactState, Fact, InquiryResult};

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Scope {
    Excluded,
    OnDemand,
    Watching,
}
#[derive(Clone, Copy)]
pub enum State {
    Never,
    Busy,
    Sent,
    Uncertain,
}
pub struct Member<'a> {
    pub id: &'a str,
    pub epoch: u64,
    pub scope: Scope,
    pub selected: bool,
    /// Host has verified identity, enablement, binding and current grant.
    pub authority: Authority,
    pub fact: Option<Fact<'a>>,
    pub work: Option<Fact<'a>>,
    pub state: State,
}
#[derive(Debug, PartialEq, Eq)]
pub struct Row<'a> {
    pub id: &'a str,
    pub epoch: u64,
    pub fact: Option<&'a str>,
    pub ask_once: bool,
    pub needs_batch_approval: bool,
}

/// Recognize only complete global review questions. No text here grants work authority.
pub fn review<'a>(question: &str, members: &'a [Member<'a>]) -> Option<Vec<Row<'a>>> {
    let q = question
        .trim()
        .trim_end_matches(&['。', '！', '!', '？', '?'][..])
        .trim();
    let q = ["请帮我", "帮我", "请", "麻烦"]
        .iter()
        .find_map(|p| q.strip_prefix(p))
        .unwrap_or(q)
        .trim();
    if ![
        "全局复盘",
        "复盘全局",
        "复盘一下全局",
        "全局进展",
        "全局进展怎么样",
        "所有关注的任务进展",
        "我关注的任务进展",
    ]
    .contains(&q)
        || members
            .iter()
            .filter(|m| m.selected && m.scope != Scope::Excluded)
            .count()
            > 10
        || members.iter().any(|m| m.id.is_empty() || m.id.len() > 256)
        || members
            .iter()
            .enumerate()
            .any(|(i, m)| members[i + 1..].iter().any(|n| n.id == m.id))
    {
        return None;
    }
    let mut rows = Vec::new();
    for m in members
        .iter()
        .filter(|m| m.selected && crate::authorized(&m.authority) && m.scope != Scope::Excluded)
    {
        let state = match m.state {
            State::Never => ContactState::Never,
            State::Busy => ContactState::Busy,
            State::Sent => ContactState::Sent,
            State::Uncertain => ContactState::Uncertain,
        };
        let copy_fact = |f: &Option<Fact<'a>>| {
            f.as_ref().map(|v| Fact {
                text: v.text,
                truncated: v.truncated,
            })
        };
        let (fact, ask_once) =
            match crate::finish(&m.authority, copy_fact(&m.fact), copy_fact(&m.work), state) {
                InquiryResult::Report(text) => (Some(text), false),
                InquiryResult::Gap { ask_once } => (None, ask_once),
                InquiryResult::Denied => (None, false),
            };
        rows.push(Row {
            id: m.id,
            epoch: m.epoch,
            fact,
            ask_once,
            needs_batch_approval: false,
        });
    }
    if rows.iter().filter(|r| r.ask_once).count() > 1 {
        for row in &mut rows {
            row.needs_batch_approval = row.ask_once;
            row.ask_once = false;
        }
    }
    Some(rows)
}

/// Host-owned receipt check, performed atomically with recording the report.
/// Unknown, replayed, or unverified deliveries must not be projected.
#[derive(Clone, Copy)]
pub enum ReplyReceipt {
    NewVerified,
    Replay,
    Unknown,
}

/// Bind a late answer to its original question and target generation. Host supplies
/// current authorization and must atomically deduplicate stable message identities.
pub fn late_reply<'a>(
    original_question: &str,
    reply_question: &str,
    original_id: &str,
    original_epoch: u64,
    current: &Member<'_>,
    receipt: ReplyReceipt,
    reply: Fact<'a>,
) -> Option<&'a str> {
    if !matches!(current.state, State::Sent)
        || !matches!(receipt, ReplyReceipt::NewVerified)
        || original_question.is_empty()
        || original_question != reply_question
        || original_id != current.id
        || original_epoch != current.epoch
        || !current.selected
        || !crate::authorized(&current.authority)
        || current.scope == Scope::Excluded
    {
        return None;
    }
    match crate::finish(&current.authority, Some(reply), None, ContactState::Sent) {
        InquiryResult::Report(text) => Some(text),
        _ => None,
    }
}
