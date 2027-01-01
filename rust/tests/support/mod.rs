//! Synthetic independent host: this is a test consumer, not a production authority.
use mishu_inquiry::{
    begin, finish, Authority, ContactState, Decision, Directory, Fact, InquiryResult, Target,
};
use std::collections::HashMap;

#[derive(Debug, PartialEq, Eq)]
pub enum Reply {
    Fact(&'static str, &'static str),
    Gap,
    Refused,
    Replay,
}

#[derive(Clone, Copy)]
pub enum Change {
    None,
    Revoke,
    Rename,
    Binding,
    Readd,
    RevokeAfterRead,
}

pub struct Host {
    pub reads: usize,
    pub contacts: usize,
    pub writes: usize,
    pub rival: bool,
    pub gap: bool,
    pub selected: bool,
    pub enabled: bool,
    pub binding: u64,
    pub epoch: u64,
    pub title: &'static str,
    pub contact: ContactState,
    requests: HashMap<String, String>,
}
impl Host {
    pub fn new() -> Self {
        Self {
            reads: 0,
            contacts: 0,
            writes: 0,
            rival: false,
            gap: false,
            selected: true,
            enabled: true,
            binding: 1,
            epoch: 1,
            title: "载酒江湖",
            contact: ContactState::Never,
            requests: HashMap::new(),
        }
    }
    pub fn query(&mut self, request: &str, question: &str, revoke_before_read: bool) -> Reply {
        self.query_changed(
            request,
            question,
            if revoke_before_read {
                Change::Revoke
            } else {
                Change::None
            },
        )
    }
    pub fn query_changed(&mut self, request: &str, question: &str, change: Change) -> Reply {
        if let Some(old) = self.requests.get(request) {
            return if old == question {
                Reply::Replay
            } else {
                Reply::Refused
            };
        }
        self.requests
            .insert(request.to_owned(), question.to_owned());
        if !self.enabled {
            return Reply::Refused;
        }
        let mut rows = vec![Target {
            id: "a",
            title: self.title,
            selected: self.selected,
        }];
        if self.rival {
            rows.push(Target {
                id: "b",
                title: "看看我的载酒江湖",
                selected: false,
            });
        }
        let initial = Authority {
            authenticated: true,
            enabled: self.enabled,
            trusted_source: true,
            selected: self.selected,
            binding_matches: true,
            epoch_matches: true,
        };
        let id = match begin(
            &initial,
            Directory {
                complete: true,
                targets: &rows,
            },
            question,
        ) {
            Decision::Read(id) => id.to_owned(),
            _ => return Reply::Refused,
        };
        let (binding, epoch, title) = (self.binding, self.epoch, self.title);
        match change {
            Change::None | Change::RevokeAfterRead => {}
            Change::Revoke => self.selected = false,
            Change::Rename => self.title = "新名称",
            Change::Binding => self.binding += 1,
            Change::Readd => self.epoch += 1,
        };
        if !self.enabled
            || !self.selected
            || self.binding != binding
            || self.epoch != epoch
            || self.title != title
        {
            return Reply::Refused;
        }
        self.reads += 1;
        let (id, fact) = match id.as_str() {
            "a" => (
                "a",
                if self.gap {
                    "收到。"
                } else {
                    "已完成接口检查。"
                },
            ),
            _ => return Reply::Refused,
        };
        if matches!(change, Change::RevokeAfterRead) {
            self.selected = false;
        }
        let authority = Authority {
            authenticated: true,
            enabled: self.enabled,
            trusted_source: true,
            selected: self.selected,
            binding_matches: self.binding == binding,
            epoch_matches: self.epoch == epoch,
        };
        match finish(
            &authority,
            Some(Fact {
                text: fact,
                truncated: false,
            }),
            None,
            self.contact,
        ) {
            InquiryResult::Report(text) => Reply::Fact(id, text),
            InquiryResult::Gap { ask_once } => {
                if ask_once {
                    // Reserve before transmission. The synthetic delivery outcome is unknown.
                    self.contact = ContactState::Uncertain;
                    self.contacts += 1;
                }
                Reply::Gap
            }
            InquiryResult::Denied => Reply::Refused,
        }
    }
}
