//! Pure report-window decisions. Host authenticates and owns stable identities and receipts.
use crate::{Decision, Directory};
const HOUR: u64 = 3_600_000;
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Window {
    pub id: String,
    pub last_user_at: u64,
}
pub struct ChannelAuthority {
    pub authenticated: bool,
    pub enabled: bool,
    pub trusted_source: bool,
    pub binding_matches: bool,
}
impl ChannelAuthority {
    fn valid(&self) -> bool {
        self.authenticated && self.enabled && self.trusted_source && self.binding_matches
    }
}
pub struct MemberAuthority {
    pub selected: bool,
    pub grant_current: bool,
}
impl MemberAuthority {
    fn valid(&self) -> bool {
        self.selected && self.grant_current
    }
}
pub struct UserMessage<'a> {
    pub id: &'a str,
    pub at: u64,
    pub text: &'a str,
    pub fresh_identity: bool,
}
/// Conservative recognition using the existing inquiry and review decision rules.
/// This classifies a message, and grants no authority to read or contact a target.
pub fn inquiry(text: &str, directory: Directory<'_>) -> bool {
    let q = text.trim();
    if q.is_empty()
        || q.len() > 4800
        || [
            "收到",
            "已阅",
            "明白",
            "知道了",
            "好的",
            "谢谢",
            "仅信息通知",
            "派工给",
            "授权",
            "批准",
            "不要",
            "不必",
            "不用",
            "别",
            "以后叫我",
            "请先不要",
            "暂时不用",
        ]
        .iter()
        .any(|p| q.starts_with(p))
    {
        return false;
    }
    if crate::survey::review(q, &[]).is_some() || q == "我关注的任务进展情况和下一步需要做什么"
    {
        return true;
    }
    let direct = [
        "请帮我查一下",
        "帮我查一下",
        "请查一下",
        "查一下",
        "请问",
        "",
    ]
    .iter()
    .find_map(|prefix| q.strip_prefix(prefix))
    .unwrap_or(q);
    if directory.complete
        && directory.targets.iter().any(|t| {
            t.selected
                && !t.title.is_empty()
                && direct.strip_prefix(t.title).is_some_and(|rest| {
                    ["进度咋样了", "状态是什么样的", "做到哪一步了"].contains(&rest)
                })
        })
    {
        return true;
    }
    if matches!(crate::resolve(directory, q), Decision::Read(_)) {
        return true;
    }
    // Legacy global questions are not target resolution or permission to read.
    [
        "现在进展如何？",
        "现在进展如何?",
        "进度",
        "进展",
        "状态",
        "情况",
    ]
    .contains(&q)
}
/// Caller atomically deduplicates the original message identity before calling.
pub fn accept(
    previous: Option<&Window>,
    authority: &ChannelAuthority,
    message: &UserMessage<'_>,
    received_at: u64,
    directory: Directory<'_>,
) -> Option<Window> {
    let unchanged = || previous.cloned();
    if !authority.valid()
        || !message.fresh_identity
        || message.id.is_empty()
        || message.text.trim().is_empty()
        || message.at == 0
        || received_at == 0
        || message.at > received_at
        || received_at - message.at > HOUR
        || previous.is_some_and(|w| message.at <= w.last_user_at)
    {
        return unchanged();
    }
    if let Some(w) = previous {
        if w.last_user_at > 0 && message.at - w.last_user_at <= HOUR {
            return Some(Window {
                id: w.id.clone(),
                last_user_at: message.at,
            });
        }
    }
    if inquiry(message.text, directory) {
        Some(Window {
            id: message.id.to_owned(),
            last_user_at: message.at,
        })
    } else {
        unchanged()
    }
}
#[derive(Debug, Clone, Copy)]
pub enum Delivery {
    Never,
    Sent,
    Unknown,
}
#[derive(Debug, PartialEq, Eq)]
pub struct Route {
    pub secretary: bool,
    pub wechat: bool,
}
/// Recheck target grant and both durable receipts immediately before each independent send.
pub fn route(
    window: Option<&Window>,
    channel: &ChannelAuthority,
    member: &MemberAuthority,
    window_id: &str,
    now: u64,
    secretary_delivery: Delivery,
    wechat_delivery: Delivery,
) -> Route {
    let active = window.is_some_and(|w| {
        !window_id.is_empty()
            && w.id == window_id
            && w.last_user_at > 0
            && now >= w.last_user_at
            && now - w.last_user_at <= HOUR
    });
    Route {
        secretary: member.valid() && matches!(secretary_delivery, Delivery::Never),
        wechat: member.valid()
            && channel.valid()
            && active
            && matches!(wechat_delivery, Delivery::Never),
    }
}
