//! Pure inquiry resolution. Authentication, current grants and all effects belong to the caller.
#[derive(Debug)]
pub struct Target<'a> {
    pub id: &'a str,
    pub title: &'a str,
    pub selected: bool,
}
pub struct Directory<'a> {
    pub complete: bool,
    pub targets: &'a [Target<'a>],
}
#[derive(Debug, PartialEq, Eq)]
pub enum Decision<'a> {
    Read(&'a str),
    Clarify,
}

/// Resolve only a whole direct progress question against a complete trusted directory.
/// A returned ID is a proposal: the caller must recheck authority and binding before reading.
pub fn resolve<'a>(directory: Directory<'a>, question: &str) -> Decision<'a> {
    if !directory.complete
        || question.len() > 4800
        || directory.targets.iter().any(|t| t.id.is_empty())
        || directory
            .targets
            .iter()
            .enumerate()
            .any(|(i, a)| directory.targets[i + 1..].iter().any(|b| a.id == b.id))
    {
        return Decision::Clarify;
    }
    let q = question
        .trim()
        .trim_end_matches(&['?', '？', '。', '！', '!'][..])
        .trim();
    if [
        "不要", "不许", "不用", "别", "禁止", "无需", "不必", "请勿", "勿",
    ]
    .iter()
    .any(|n| q.starts_with(n))
    {
        return Decision::Clarify;
    }
    let stripped = ["请帮我", "麻烦帮我", "帮我", "请", "麻烦"]
        .iter()
        .find_map(|p| q.strip_prefix(p))
        .unwrap_or(q);
    let stripped = [
        "查一下",
        "查看一下",
        "查查",
        "查询",
        "查下",
        "看看",
        "看一下",
        "看下",
        "查看",
        "汇报一下",
        "汇报",
        "告诉我",
        "说说",
        "简报",
        "了解一下",
        "查",
        "看",
    ]
    .iter()
    .find_map(|p| stripped.strip_prefix(p))
    .unwrap_or(stripped)
    .trim();
    let negative = [
        "不要", "不许", "不用", "别", "禁止", "无需", "不必", "请勿", "勿",
    ];
    let plain = ["请", "麻烦", "先", "暂时"]
        .iter()
        .fold(q, |s, p| s.strip_prefix(p).unwrap_or(s));
    if negative
        .iter()
        .any(|n| plain.starts_with(n) || stripped.starts_with(n))
    {
        return Decision::Clarify;
    }
    let mut found: Vec<&Target> = Vec::new();
    for input in [q, stripped] {
        let suffixes = [
            "进展怎么样了",
            "进度怎么样了",
            "进展怎样了",
            "进展咋样了",
            "进展如何了",
            "进度如何了",
            "情况如何了",
            "状态如何了",
            "怎么样了",
            "如何了",
            "进展怎么样",
            "进度怎么样",
            "进展如何",
            "进度如何",
            "进展",
            "进度",
            "状态",
            "情况",
        ];
        let Some(label) = suffixes.iter().find_map(|s| input.strip_suffix(s)) else {
            continue;
        };
        let label = label.trim();
        if label.is_empty() {
            continue;
        }
        if let Some(id) = [
            "任务 ID:",
            "任务 ID：",
            "任务ID:",
            "任务ID：",
            "ID:",
            "ID：",
            "id:",
            "id：",
        ]
        .iter()
        .find_map(|prefix| label.strip_prefix(prefix))
        {
            let id = id.trim();
            for t in directory
                .targets
                .iter()
                .filter(|t| !id.is_empty() && t.id == id)
            {
                if !found.iter().any(|x| x.id == t.id) {
                    found.push(t);
                }
            }
            continue;
        }
        let mut labels = vec![label];
        for ending in [
            "的最新",
            "的目前",
            "的最近",
            "的现在",
            "的当前",
            "的今天",
            "最新的",
            "目前的",
            "最近的",
            "现在的",
            "当前的",
            "今天的",
            "的",
        ] {
            if let Some(x) = label.strip_suffix(ending) {
                labels.push(x.trim());
            }
        }
        if let Some(x) = label
            .strip_prefix("任务")
            .or_else(|| label.strip_prefix("项目"))
            .or_else(|| label.strip_prefix("对话"))
        {
            labels.push(x.trim());
        }
        for name in labels {
            let name = [("「", "」"), ("“", "”"), ("\"", "\""), ("【", "】")]
                .iter()
                .find_map(|(a, b)| name.strip_prefix(a).and_then(|v| v.strip_suffix(b)))
                .unwrap_or(name);
            fn unbook(s: &str) -> &str {
                s.strip_prefix('《')
                    .and_then(|v| v.strip_suffix('》'))
                    .unwrap_or(s)
            }
            if name.is_empty() {
                continue;
            }
            let shorthand = name.strip_prefix("我的").filter(|s| !s.is_empty());
            let matches: Vec<_> = directory
                .targets
                .iter()
                .filter(|t| {
                    t.id == name
                        || unbook(t.title) == unbook(name)
                        || shorthand.is_some_and(|s| t.id == s || unbook(t.title) == unbook(s))
                })
                .collect();
            if !matches.is_empty() {
                for t in matches {
                    if !found.iter().any(|x| x.id == t.id) {
                        found.push(t);
                    }
                }
                break;
            }
        }
    }
    if found.len() == 1 && found[0].selected {
        Decision::Read(found[0].id)
    } else {
        Decision::Clarify
    }
}

pub struct Fact<'a> {
    pub text: &'a str,
    pub truncated: bool,
}
#[derive(Debug, PartialEq, Eq)]
pub enum Outcome<'a> {
    Fact(&'a str),
    Gap,
}
/// Project one caller-verified current fact; stale includes changed authority or binding.
pub fn answer(fact: Option<Fact<'_>>, stale: bool) -> Outcome<'_> {
    if stale {
        return Outcome::Gap;
    }
    let Some(fact) = fact else {
        return Outcome::Gap;
    };
    let value = fact
        .text
        .trim()
        .trim_end_matches(&['。', '！', '!', '.', '？', '?'][..])
        .trim();
    let placeholders = [
        "收到",
        "收到了",
        "好的",
        "好",
        "明白",
        "明白了",
        "未知",
        "不知道",
        "不清楚",
        "稍等",
        "我先查一下",
        "我去看看",
        "我会处理",
        "我先看看",
        "暂无进展信息",
        "暂无记录",
        "暂无消息",
        "暂无可核实的进展",
        "unknown",
        "ok",
        "acknowledged",
        "got it",
    ];
    let substantive = value
        .split(
            &[
                '，', ',', '。', '！', '？', '.', '!', '?', '…', '；', ';', '\n',
            ][..],
        )
        .map(str::trim)
        .filter(|x| !x.is_empty())
        .any(|x| {
            let promise = x
                .strip_prefix('我')
                .map(|v| {
                    let v = ["先", "会", "将"]
                        .iter()
                        .find_map(|p| v.strip_prefix(p))
                        .unwrap_or(v);
                    let v = v.strip_prefix('去').unwrap_or(v);
                    ["看一下", "查一下", "看看", "处理", "开始", "检查一下"].contains(&v)
                })
                .unwrap_or(false);
            !promise && !placeholders.iter().any(|p| x.eq_ignore_ascii_case(p))
        });
    if fact.truncated || !substantive {
        Outcome::Gap
    } else {
        Outcome::Fact(fact.text)
    }
}

/// Trusted Host checks at the time of the operation, not claims from a model.
pub struct Authority {
    pub authenticated: bool,
    pub enabled: bool,
    pub trusted_source: bool,
    pub selected: bool,
    pub binding_matches: bool,
    pub epoch_matches: bool,
}
#[derive(Debug, Clone, Copy)]
pub enum ContactState {
    Never,
    Busy,
    Sent,
    Uncertain,
}
#[derive(Debug, PartialEq, Eq)]
pub enum Contact {
    AskOnce,
    None,
}
/// A proposal only. Caller reserves the stable identity atomically and rechecks
/// authority before the information-only delivery; unknown delivery is never retried.
pub fn contact_decision(a: &Authority, gap: bool, state: ContactState) -> Contact {
    if a.authenticated
        && a.enabled
        && a.trusted_source
        && a.selected
        && a.binding_matches
        && a.epoch_matches
        && gap
        && matches!(state, ContactState::Never)
    {
        Contact::AskOnce
    } else {
        Contact::None
    }
}

#[derive(Debug, PartialEq, Eq)]
pub enum Comparison {
    Agrees,
    Conflict,
    Gap,
}
/// Compare verified sources conservatively, retaining original text for display.
pub fn compare_facts(a: &Fact<'_>, b: &Fact<'_>) -> Comparison {
    if a.truncated || b.truncated || a.text.trim().is_empty() || b.text.trim().is_empty() {
        return Comparison::Gap;
    }
    fn normalize(input: &str) -> String {
        let text = input.trim();
        if text.contains(['/', '\\']) {
            return text.to_string();
        }
        let mut output = String::new();
        let mut previous_space = false;
        for c in text.chars() {
            if c == ' ' && previous_space {
                continue;
            }
            output.push(c);
            previous_space = c == ' ';
        }
        if output.ends_with('。')
            && output
                .chars()
                .rev()
                .nth(1)
                .is_some_and(char::is_alphanumeric)
        {
            output.pop();
        } else if output.ends_with('.')
            && output
                .chars()
                .rev()
                .nth(1)
                .is_some_and(|c| ('\u{4e00}'..='\u{9fff}').contains(&c))
        {
            output.pop();
        }
        output
    }
    if normalize(a.text) == normalize(b.text) {
        Comparison::Agrees
    } else {
        Comparison::Conflict
    }
}

fn authorized(a: &Authority) -> bool {
    a.authenticated
        && a.enabled
        && a.trusted_source
        && a.selected
        && a.binding_matches
        && a.epoch_matches
}
/// First stage: the caller provides the complete scoped directory and trusted current authority.
pub fn begin<'a>(authority: &Authority, directory: Directory<'a>, question: &str) -> Decision<'a> {
    if authorized(authority) {
        resolve(directory, question)
    } else {
        Decision::Clarify
    }
}
#[derive(Debug, PartialEq, Eq)]
pub enum InquiryResult<'a> {
    Report(&'a str),
    Gap { ask_once: bool },
    Denied,
}
/// Second stage: the caller revalidates authority and supplies bounded current evidence.
/// `ask_once` is a proposal for an information-only question, never a dispatch.
pub fn finish<'a>(
    authority: &Authority,
    reply: Option<Fact<'a>>,
    work: Option<Fact<'a>>,
    state: ContactState,
) -> InquiryResult<'a> {
    if !authorized(authority) {
        return InquiryResult::Denied;
    }
    if reply
        .as_ref()
        .is_some_and(|f| f.text.chars().count() > 4000)
        || work.as_ref().is_some_and(|f| f.text.chars().count() > 4000)
    {
        return InquiryResult::Gap { ask_once: false };
    }
    let gap = match (reply.as_ref(), work.as_ref()) {
        (Some(a), Some(b)) if a.truncated || b.truncated => true,
        (Some(a), Some(b))
            if matches!(
                answer(
                    Some(Fact {
                        text: a.text,
                        truncated: a.truncated
                    }),
                    false
                ),
                Outcome::Fact(_)
            ) && matches!(
                answer(
                    Some(Fact {
                        text: b.text,
                        truncated: b.truncated
                    }),
                    false
                ),
                Outcome::Fact(_)
            ) && compare_facts(a, b) != Comparison::Agrees =>
        {
            true
        }
        (Some(a), _) if a.truncated => true,
        (_, Some(b)) if b.truncated => true,
        _ => false,
    };
    if !gap {
        for f in [reply.as_ref(), work.as_ref()].into_iter().flatten() {
            if let Outcome::Fact(text) = answer(
                Some(Fact {
                    text: f.text,
                    truncated: false,
                }),
                false,
            ) {
                return InquiryResult::Report(text);
            }
        }
    }
    InquiryResult::Gap {
        ask_once: contact_decision(authority, true, state) == Contact::AskOnce,
    }
}

pub mod adapter;
pub mod continuity;
pub mod dispatch;
pub mod expression;
pub mod survey;
pub mod task_memory;
pub mod watch;
pub mod wechat;
pub mod wechat_inquiry;
pub mod wechat_reply;
pub mod wechat_setup;
pub mod wechat_watch;

pub mod intervention;
