//! Read-only, bounded next-turn projection. Host supplies and revalidates scope;
//! this module owns neither delivery, persistence, secrets nor execution.
use crate::{authorized, Authority};
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Entry<'a> {
    pub key: &'a str,
    pub value: &'a str,
}
pub struct Snapshot<'a> {
    pub task_id: &'a str,
    pub original: &'a str,
    pub restrictions: &'a [&'a str],
    pub corrections: &'a [Entry<'a>],
    pub facts: &'a [Entry<'a>],
    pub supervision: &'a str,
    pub remaining_authority: &'a str,
    pub attempts_used: u32,
    pub consumed: bool,
}
pub struct View<'a> {
    pub original: &'a str,
    pub restrictions: Vec<&'a str>,
    pub corrections: Vec<Entry<'a>>,
    pub facts: Vec<Entry<'a>>,
    pub supervision: &'a str,
    pub remaining_authority: &'a str,
    pub attempts_used: u32,
}
fn safe(s: &str) -> bool {
    let lower = s.to_lowercase();
    !lower.split_whitespace().any(|word| word.starts_with("sk-"))
        && !s.trim().is_empty()
        && s.chars().count() <= 1000
        && !s.contains(['\n', '\r'])
        && ![
            "bearer ",
            "password",
            "api_key",
            "api-key",
            "token",
            "private key",
        ]
        .iter()
        .any(|x| lower.contains(x))
}
/// The caller must supply explicitly selected, sanitized user-visible facts and recheck
/// authority at consumption. No history, credentials or executable actions are accepted.
pub fn next_turn<'a>(a: &Authority, task_id: &str, s: &Snapshot<'a>) -> Option<View<'a>> {
    if !authorized(a)
        || s.consumed
        || task_id != s.task_id
        || !safe(task_id)
        || !safe(s.original)
        || !safe(s.supervision)
        || !safe(s.remaining_authority)
        || s.original.len()
            + s.supervision.len()
            + s.remaining_authority.len()
            + s.restrictions.iter().map(|x| x.len()).sum::<usize>()
            + s.corrections
                .iter()
                .chain(s.facts)
                .map(|x| x.key.len() + x.value.len())
                .sum::<usize>()
            > 8000
        || s.restrictions.len() > 16
        || s.corrections.len() > 16
        || s.facts.len() > 16
        || s.restrictions.iter().any(|v| !safe(v))
        || s.corrections
            .iter()
            .chain(s.facts)
            .any(|v| !safe(v.key) || !safe(v.value))
        || s.corrections
            .iter()
            .enumerate()
            .any(|(i, x)| s.corrections[i + 1..].iter().any(|y| x.key == y.key))
    {
        return None;
    }
    Some(View {
        original: s.original,
        restrictions: s.restrictions.to_vec(),
        corrections: s.corrections.to_vec(),
        facts: s
            .facts
            .iter()
            .copied()
            .filter(|f| !s.corrections.iter().any(|c| c.key == f.key))
            .collect(),
        supervision: s.supervision,
        remaining_authority: s.remaining_authority,
        attempts_used: s.attempts_used,
    })
}
