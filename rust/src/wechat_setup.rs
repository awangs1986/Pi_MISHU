//! Setup entry recognition only. Host retains pairing, confirmation and credentials.
pub struct Authority {
    pub owner: bool,
    pub enabled: bool,
    pub trusted_source: bool,
    pub primary_secretary: bool,
    pub bound_secretary: bool,
}
pub enum Entry<'a> {
    Menu,
    Command(&'a str),
    Text(&'a str),
}
#[derive(Debug, PartialEq, Eq)]
pub enum Action {
    OpenPanel,
    Chat,
}
fn remove<'a>(s: &'a str, options: &[&str]) -> &'a str {
    options.iter().find_map(|p| s.strip_prefix(p)).unwrap_or(s)
}
fn natural(text: &str) -> bool {
    let s = text
        .trim()
        .trim_end_matches(&['。', '！', '!', '？', '?', '～', '~'][..])
        .trim();
    if s.len() > 1000 || s.contains('\n') {
        return false;
    }
    let mut direct = remove(s, &["请", "麻烦"]);
    direct = remove(direct, &["帮我", "替我", "给我"]);
    let requested = ["绑定", "连接", "配置", "设置", "开通"].iter().any(|verb| {
        direct.strip_prefix(verb).is_some_and(|x| {
            let x = remove(x, &["一下"]);
            let x = remove(x, &["我的"]);
            let Some(x) = x.strip_prefix("微信") else {
                return false;
            };
            let x = remove(x, &["账号", "账户", "直聊"]);
            matches!(x, "" | "吧" | "呀" | "呢")
        })
    });
    if requested {
        return true;
    }
    let Some(x) = ["我想", "我要", "我希望"]
        .iter()
        .find_map(|p| s.strip_prefix(p))
    else {
        return false;
    };
    if ["用微信和你联系", "用微信跟你联系", "用微信联系你"]
        .iter()
        .any(|p| {
            x.strip_prefix(p)
                .is_some_and(|v| matches!(v, "" | "吧" | "呀" | "呢"))
        })
    {
        return true;
    }
    ["绑定", "连接", "配置", "设置"].iter().any(|v| {
        x.strip_prefix(v).is_some_and(|rest| {
            let rest = remove(rest, &["一下"]);
            let rest = remove(rest, &["我的"]);
            rest.strip_prefix("微信")
                .is_some_and(|tail| matches!(tail, "" | "吧" | "呀" | "呢"))
        })
    })
}
pub fn decide(authority: &Authority, entry: Entry<'_>) -> Action {
    if !(authority.owner
        && authority.enabled
        && authority.trusted_source
        && authority.bound_secretary)
    {
        return Action::Chat;
    }
    if match entry {
        Entry::Menu => true,
        Entry::Command(s) => authority.primary_secretary && s.trim() == "/mishu-wechat",
        Entry::Text(s) => authority.primary_secretary && natural(s),
    } {
        Action::OpenPanel
    } else {
        Action::Chat
    }
}
