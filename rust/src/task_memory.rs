//! Task-memory decisions over trusted Host snapshots. No persistence or effects live here.
#[derive(Debug)]
pub struct Target<'a> {
    pub id: &'a str,
    pub title: &'a str,
    pub selected: bool,
}
pub struct Context<'a> {
    pub authenticated: bool,
    pub enabled: bool,
    pub trusted: bool,
    pub binding_current: bool,
    pub epoch_current: bool,
    pub targets: &'a [Target<'a>],
}
#[derive(Debug, PartialEq, Eq)]
pub enum Action {
    None,
    Recall {
        id: String,
        key: String,
    },
    Save {
        id: String,
        key: String,
        value: String,
    },
}
fn safe(s: &str) -> bool {
    let lower = s.to_lowercase();
    !s.contains(['\r', '\n'])
        && ![
            "sk-",
            "xai-",
            "pi_coffee_mishu_token",
            "bearer",
            "password",
            "api_key",
            "api-key",
            "token",
        ]
        .iter()
        .any(|x| lower.contains(x))
}
/// Whole direct utterances only. Host must revalidate authority before applying the proposal.
pub fn decide(ctx: &Context<'_>, text: &str) -> Action {
    if !(ctx.authenticated
        && ctx.enabled
        && ctx.trusted
        && ctx.binding_current
        && ctx.epoch_current)
        || text.chars().count() > 1200
        || !safe(text)
    {
        return Action::None;
    }
    let line = text
        .trim()
        .trim_end_matches(&['。', '！', '？', '!', '?'][..])
        .trim();
    if ["不要", "不用", "别", "不许", "禁止", "请勿", "无需"]
        .iter()
        .any(|s| line.starts_with(s))
    {
        return Action::None;
    }
    let line = if line.starts_with("请问") {
        line
    } else {
        line.strip_prefix("请").unwrap_or(line)
    };
    let line = line.strip_prefix("帮我").unwrap_or(line);
    let save = ["记住", "记下", "更正"]
        .iter()
        .find_map(|p| line.strip_prefix(p));
    let (body, value) = if let Some(s) = save {
        let Some((left, value)) = s
            .rsplit_once('是')
            .or_else(|| s.rsplit_once('为'))
            .or_else(|| s.rsplit_once('：'))
            .or_else(|| s.rsplit_once(':'))
        else {
            return Action::None;
        };
        (left.trim(), Some(value.trim()))
    } else {
        let line = line.strip_prefix("请问").unwrap_or(line).trim();
        let suffixes = [
            "是什么",
            "是多少",
            "是谁",
            "是哪天",
            "是哪里",
            "是哪个",
            "叫什么",
            "是多少号",
        ];
        let line = line.strip_suffix("来着").unwrap_or(line);
        let Some(left) = suffixes.iter().find_map(|s| line.strip_suffix(s)) else {
            return Action::None;
        };
        (left.trim(), None)
    };
    let Some((label, key)) = body
        .rsplit_once('的')
        .or_else(|| body.split_once('：'))
        .or_else(|| body.split_once(':'))
    else {
        return Action::None;
    };
    let (label, key) = (label.trim(), key.trim());
    if label.is_empty()
        || key.is_empty()
        || key.chars().count() > 64
        || key.contains(['，', '。', '！', '？', '：', ':'])
        || ["进展", "进度", "状态", "情况"].contains(&key)
    {
        return Action::None;
    }
    let matches: Vec<_> = ctx
        .targets
        .iter()
        .filter(|t| t.id == label || t.title == label)
        .collect();
    if matches.len() != 1 || !matches[0].selected || matches[0].id.is_empty() {
        return Action::None;
    }
    let id = matches[0].id.to_owned();
    let key = key.to_owned();
    match value {
        Some(v) if !v.is_empty() && v.chars().count() <= 800 => Action::Save {
            id,
            key,
            value: v.to_owned(),
        },
        None => Action::Recall { id, key },
        _ => Action::None,
    }
}
/// A receipt is projected only after a fresh authority check and exact identity match.
pub fn project<'a>(
    ctx: &Context<'_>,
    request: &Action,
    receipt: &'a Receipt<'a>,
) -> Option<&'a str> {
    if !(ctx.authenticated
        && ctx.enabled
        && ctx.trusted
        && ctx.binding_current
        && ctx.epoch_current)
    {
        return None;
    }
    if let Action::Recall { id, key } = request {
        if ctx
            .targets
            .iter()
            .filter(|t| t.id == id && t.selected)
            .count()
            == 1
            && receipt.id == id
            && receipt.key == key
            && receipt.revision_matches
            && !receipt.value.is_empty()
            && receipt.value.chars().count() <= 800
            && safe(receipt.value)
        {
            return Some(receipt.value);
        }
    }
    None
}
pub struct Receipt<'a> {
    pub id: &'a str,
    pub key: &'a str,
    pub value: &'a str,
    pub revision_matches: bool,
}

/// Host supplies confirmed removal, explicit disposition, and membership generation.
/// Effects are proposals; Host owns file operations and delivery receipts.
pub enum Event {
    Removed,
    Disposition {
        delete: bool,
    },
    Report {
        selected: bool,
        current_generation: bool,
    },
}
#[derive(Debug, PartialEq, Eq)]
pub enum Effect {
    StopAndAskDelete,
    DeleteFile,
    KeepFile,
    SuppressReport,
    AllowReport,
}
pub fn lifecycle(event: Event) -> Effect {
    match event {
        Event::Removed => Effect::StopAndAskDelete,
        Event::Disposition { delete: true } => Effect::DeleteFile,
        Event::Disposition { delete: false } => Effect::KeepFile,
        Event::Report {
            selected: true,
            current_generation: true,
        } => Effect::AllowReport,
        Event::Report { .. } => Effect::SuppressReport,
    }
}
