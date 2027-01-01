//! Bounded expression data; caller authenticates direct foreground messages and owns persistence.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Tone {
    Friendly,
    Formal,
    Concise,
}
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Style {
    pub address: String,
    pub tone: Tone,
}
impl Default for Style {
    fn default() -> Self {
        Self {
            address: "老板".into(),
            tone: Tone::Friendly,
        }
    }
}
pub struct Turn {
    pub current: Style,
    pub saved: Style,
    pub changed: bool,
}
fn valid_address(s: &str) -> bool {
    let n = s.chars().count();
    n > 0
        && n <= 16
        && s.chars().all(|c| c.is_alphabetic() || c == '·')
        && s.chars().any(char::is_alphabetic)
}
/// Apply only whole direct corrections; no task facts or execution authority are inferred.
pub fn for_turn(saved: Option<&Style>, text: &str) -> Turn {
    let previous = saved
        .cloned()
        .filter(|s| valid_address(&s.address))
        .unwrap_or_default();
    let mut current = previous.clone();
    let mut request = text.trim().trim_end_matches(&['。', '！', '!'][..]).trim();
    if let Some((first, second)) = request.split_once(['，', ',']) {
        if (first.starts_with("别再叫我")
            || first.starts_with("不要再叫我")
            || first.starts_with("别叫我")
            || first.starts_with("不要叫我"))
            && (second.trim().starts_with("改叫我")
                || second.trim().starts_with("叫我")
                || second.trim().starts_with("以后叫我"))
        {
            request = second.trim();
        }
    }
    let mut temporary = false;
    let mut timed = false;
    for prefix in [
        "从现在开始",
        "从现在起",
        "这一轮",
        "这一次",
        "仅这次",
        "就这次",
        "以后",
        "今后",
        "往后",
        "这次",
        "本次",
        "本轮",
    ] {
        if let Some(rest) = request.strip_prefix(prefix).or_else(|| {
            request
                .strip_prefix("请")
                .and_then(|x| x.strip_prefix(prefix))
        }) {
            temporary = [
                "这一轮",
                "这一次",
                "仅这次",
                "就这次",
                "这次",
                "本次",
                "本轮",
            ]
            .contains(&prefix);
            timed = true;
            request = rest
                .trim_start_matches('都')
                .trim_start_matches(['，', ','])
                .trim();
            break;
        }
    }
    let parts: Vec<_> = request.split(['，', ',']).collect();
    let mut address = None;
    let mut tone = None;
    let mut valid = text.chars().count() <= 128 && parts.len() <= 2;
    for part in parts {
        let clause = part.trim().strip_prefix('请').unwrap_or(part.trim());
        let name = ["改叫我", "叫我", "称呼我", "称我为"]
            .iter()
            .find_map(|p| clause.strip_prefix(p));
        if let Some(name) = name {
            let name = name.trim();
            let name = [("「", "」"), ("“", "”"), ("\"", "\"")]
                .iter()
                .find_map(|(a, b)| name.strip_prefix(a).and_then(|x| x.strip_suffix(b)))
                .unwrap_or(name);
            if address.is_some() || !valid_address(name) {
                valid = false;
                break;
            }
            address = Some(name.to_string());
            continue;
        }
        let rest = ["语气", "说话", "回复", "回答"]
            .iter()
            .find_map(|p| clause.strip_prefix(p));
        let Some(rest) = rest else {
            valid = false;
            break;
        };
        let rest = rest.strip_prefix('更').unwrap_or(rest);
        let parsed = [
            ("亲切", Tone::Friendly),
            ("温柔", Tone::Friendly),
            ("正式", Tone::Formal),
            ("简洁", Tone::Concise),
            ("简短", Tone::Concise),
        ]
        .into_iter()
        .find_map(|(p, t)| {
            rest.strip_prefix(p)
                .filter(|suffix| ["", "一些", "一点", "点"].contains(suffix))
                .map(|_| t)
        });
        if tone.is_some() || parsed.is_none() {
            valid = false;
            break;
        }
        tone = parsed;
    }
    if !timed && address.is_none() {
        valid = false;
    }
    if valid {
        if let Some(a) = address {
            current.address = a;
        }
        if let Some(t) = tone {
            current.tone = t;
        }
    }
    let next = if temporary {
        previous.clone()
    } else {
        current.clone()
    };
    Turn {
        changed: next != previous,
        current,
        saved: next,
    }
}
