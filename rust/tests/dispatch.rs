use mishu_inquiry::{adapter::Snapshot, dispatch::*, Authority};

fn authority() -> Authority {
    Authority {
        authenticated: true,
        enabled: true,
        trusted_source: true,
        selected: true,
        binding_matches: true,
        epoch_matches: true,
    }
}
fn grant() -> Grant<'static> {
    Grant {
        message: "message-1",
        explicit: true,
        target: "original",
        work: "审代码；不跑测试，不上线",
        goal: true,
        binding: "binding-1",
        generation: "grant-1",
    }
}
fn snapshot() -> Snapshot<'static> {
    Snapshot {
        binding: "binding-1",
        grant: "grant-1",
    }
}
#[derive(Default)]
struct Host {
    events: Vec<String>,
}
impl Host {
    fn dispatch(
        &mut self,
        grant: &Grant<'_>,
        a: &Authority,
        s: Snapshot<'_>,
        target: &str,
        capability: Capability,
        delivery: Delivery,
    ) {
        match propose(grant, a, s, target, capability, delivery) {
            Proposal::Denied => (),
            Proposal::Goal { target, work } => {
                self.events.push(format!("goal:{target}:{work}"));
                self.events.push(format!("supervise:{target}"));
            }
            Proposal::Single { target, work } => {
                self.events.push(format!("notice:{target}"));
                self.events.push(format!("deliver:{target}:{work}"));
                self.events.push(format!("supervise:{target}"));
            }
        }
    }
}
#[test]
fn single_turn_notifies_before_delivery_and_supervises() {
    let mut host = Host::default();
    host.dispatch(
        &grant(),
        &authority(),
        snapshot(),
        "original",
        Capability::SingleTurn,
        Delivery::Never,
    );
    assert_eq!(
        host.events,
        vec![
            "notice:original",
            "deliver:original:审代码；不跑测试，不上线",
            "supervise:original"
        ]
    );
}
#[test]
fn goal_prefers_original_and_revocation_or_unknown_never_redelivers() {
    let mut host = Host::default();
    let mut a = authority();
    host.dispatch(
        &grant(),
        &a,
        snapshot(),
        "original",
        Capability::Goal,
        Delivery::Never,
    );
    host.dispatch(
        &grant(),
        &a,
        snapshot(),
        "original",
        Capability::Goal,
        Delivery::Unknown,
    );
    a.epoch_matches = false;
    host.dispatch(
        &grant(),
        &a,
        snapshot(),
        "original",
        Capability::Goal,
        Delivery::Never,
    );
    assert_eq!(
        host.events,
        vec![
            "goal:original:审代码；不跑测试，不上线",
            "supervise:original"
        ]
    );
}
#[test]
fn wrong_binding_or_identity_is_denied() {
    let g = grant();
    let a = authority();
    assert_eq!(
        propose(
            &g,
            &a,
            snapshot(),
            "other",
            Capability::Goal,
            Delivery::Never
        ),
        Proposal::Denied
    );
    assert_eq!(
        propose(
            &g,
            &a,
            Snapshot {
                binding: "new",
                grant: "grant-1"
            },
            "original",
            Capability::Goal,
            Delivery::Never
        ),
        Proposal::Denied
    );
    assert_eq!(
        propose(
            &g,
            &a,
            Snapshot {
                binding: "binding-1",
                grant: "revoked"
            },
            "original",
            Capability::Goal,
            Delivery::Never
        ),
        Proposal::Denied
    );
}
#[test]
fn stable_message_replay_and_changed_content_do_not_redeliver() {
    use std::collections::HashMap;
    let mut receipts = HashMap::new();
    let mut host = Host::default();
    let original = grant();
    for work in [original.work, original.work, "上线"] {
        let current = Grant { work, ..original };
        let state = if receipts.contains_key(current.message) {
            Delivery::Unknown
        } else {
            Delivery::Never
        };
        if matches!(state, Delivery::Never) {
            receipts.insert(current.message, current.work);
        }
        host.dispatch(
            &current,
            &authority(),
            snapshot(),
            "original",
            Capability::Goal,
            state,
        );
    }
    assert_eq!(
        host.events,
        vec![
            "goal:original:审代码；不跑测试，不上线",
            "supervise:original"
        ]
    );
}
#[test]
fn no_explicit_grant_or_untrusted_source_cannot_dispatch() {
    let mut g = grant();
    g.explicit = false;
    assert_eq!(
        propose(
            &g,
            &authority(),
            snapshot(),
            "original",
            Capability::Goal,
            Delivery::Never
        ),
        Proposal::Denied
    );
    let mut a = authority();
    a.trusted_source = false;
    assert_eq!(
        propose(
            &grant(),
            &a,
            snapshot(),
            "original",
            Capability::Goal,
            Delivery::Never
        ),
        Proposal::Denied
    );
}
