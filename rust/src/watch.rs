//! Pure supervision decisions. The host owns identities, authorization and receipts.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Reason {
    Text,
    Native,
    Failed,
}
#[derive(Debug, PartialEq, Eq)]
pub enum Status {
    Denied,
    Watching,
    Expired,
    Completed,
}
/// Host-owned grant snapshot, checked again before persisting or delivering a proposal.
#[derive(Clone, Copy)]
pub struct Grant {
    pub selected: bool,
    pub enabled: bool,
    pub binding_current: bool,
    pub membership: u64,
}
/// One explicit supervision agreement. Membership changes on removal and re-addition.
pub struct Subscription<'a> {
    pub id: &'a str,
    pub target: &'a str,
    pub membership: u64,
    pub until: Option<i64>,
    pub goal: Option<&'a str>,
}
#[derive(Clone, Copy)]
pub enum Phase {
    Working,
    Waiting(Reason),
}
/// Host attests identity, monotonic sequence, current run and verified goal evidence.
#[derive(Clone, Copy)]
pub struct Observation<'a> {
    pub target: &'a str,
    pub membership: u64,
    pub sequence: u64,
    pub run: &'a str,
    pub phase: Phase,
    pub detail: &'a str,
    pub wait_id: Option<&'a str>,
    pub verified_goal: Option<&'a str>,
}
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Cursor {
    pub agreement: String,
    pub target: String,
    pub membership: u64,
    pub sequence: Option<u64>,
    pub run: String,
    pub waiting: bool,
    pub interval: u64,
}
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Notice {
    pub target: String,
    pub membership: u64,
    pub run: String,
    pub interval: u64,
    pub wait_id: String,
    pub reason: Reason,
    pub detail: String,
}
#[derive(Debug, PartialEq, Eq)]
pub struct Assessment {
    pub status: Status,
    pub cursor: Cursor,
    pub notice: Option<Notice>,
}
/// A pure proposal, never an authority or receipt. The caller supplies a monotonic
/// Host sequence and verified goal ID, reserves delivery once and rechecks grants.
pub fn assess(
    grant: &Grant,
    subscription: &Subscription<'_>,
    previous: Option<&Cursor>,
    observation: &Observation<'_>,
    now: i64,
) -> Assessment {
    let mut cursor = previous.cloned().unwrap_or(Cursor {
        agreement: subscription.id.into(),
        target: subscription.target.into(),
        membership: subscription.membership,
        sequence: None,
        run: observation.run.into(),
        waiting: false,
        interval: 0,
    });
    let result = |status, cursor, notice| Assessment {
        status,
        cursor,
        notice,
    };
    if !grant.selected
        || !grant.enabled
        || !grant.binding_current
        || grant.membership != subscription.membership
        || observation.membership != subscription.membership
        || observation.target != subscription.target
        || subscription.id.is_empty()
        || subscription.target.is_empty()
        || observation.run.is_empty()
        || cursor.agreement != subscription.id
        || cursor.target != subscription.target
        || cursor.membership != subscription.membership
    {
        return result(Status::Denied, cursor, None);
    }
    if subscription.until.is_some_and(|t| now >= t) {
        return result(Status::Expired, cursor, None);
    }
    if cursor
        .sequence
        .is_some_and(|last| observation.sequence <= last)
    {
        return result(Status::Watching, cursor, None);
    }
    if matches!(observation.phase, Phase::Waiting(_))
        && (observation.run != cursor.run || observation.wait_id.map_or(true, |id| id.is_empty()))
    {
        return result(Status::Watching, cursor, None);
    }
    cursor.sequence = Some(observation.sequence);
    if matches!(observation.phase, Phase::Waiting(Reason::Text))
        && subscription
            .goal
            .is_some_and(|goal| !goal.is_empty() && observation.verified_goal == Some(goal))
    {
        return result(Status::Completed, cursor, None);
    }
    match observation.phase {
        Phase::Working => {
            cursor.run = observation.run.into();
            cursor.waiting = false;
            result(Status::Watching, cursor, None)
        }
        Phase::Waiting(reason) if cursor.run == observation.run && !cursor.waiting => {
            cursor.waiting = true;
            cursor.interval = cursor.interval.saturating_add(1);
            let detail = if reason == Reason::Failed {
                match observation.detail {
                    "rate_limit" => "模型服务已限流",
                    "authentication" => "模型服务认证未通过",
                    "upstream" => "上游服务返回错误",
                    "timeout" => "请求超时",
                    _ => "具体原因无法确认，请到原对话核对错误详情",
                }
                .to_string()
            } else {
                observation
                    .detail
                    .split_whitespace()
                    .collect::<Vec<_>>()
                    .join(" ")
                    .chars()
                    .take(360)
                    .collect()
            };
            let notice = Notice {
                target: subscription.target.into(),
                membership: subscription.membership,
                run: observation.run.into(),
                interval: cursor.interval,
                wait_id: observation.wait_id.unwrap().into(),
                reason,
                detail,
            };
            result(Status::Watching, cursor, Some(notice))
        }
        _ => result(Status::Watching, cursor, None),
    }
}
