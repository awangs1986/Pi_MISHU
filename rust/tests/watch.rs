use mishu_inquiry::watch::*;

#[test]
fn ordered_host_facts_do_not_reopen_old_runs_or_accept_unverified_completion() {
    let agreement = Subscription {
        id: "goal",
        target: "A",
        membership: 4,
        until: Some(10),
        goal: Some("report"),
    };
    let auth = Grant {
        selected: true,
        enabled: true,
        binding_current: true,
        membership: 4,
    };
    let event = Observation {
        target: "A",
        membership: 4,
        sequence: 2,
        run: "run2",
        phase: Phase::Waiting(Reason::Text),
        detail: "已完成",
        wait_id: Some("wait2"),
        verified_goal: None,
    };
    let first = assess(&auth, &agreement, None, &event, 9);
    assert_eq!(first.status, Status::Watching);
    assert_eq!(first.notice.unwrap().reason, Reason::Text);
    let stale = Observation {
        sequence: 1,
        run: "run1",
        phase: Phase::Working,
        ..event
    };
    assert_eq!(
        assess(&auth, &agreement, Some(&first.cursor), &stale, 9).notice,
        None
    );
    let completion = Observation {
        sequence: 3,
        verified_goal: Some("report"),
        ..event
    };
    assert_eq!(
        assess(&auth, &agreement, Some(&first.cursor), &completion, 9).status,
        Status::Completed
    );
    assert_eq!(
        assess(&auth, &agreement, None, &completion, 10).status,
        Status::Expired
    );
    let rejoined = Grant {
        membership: 5,
        ..auth
    };
    assert_eq!(
        assess(&rejoined, &agreement, None, &event, 9).status,
        Status::Denied
    );
}

// Synthetic independent host: it owns subscriptions, grants, cursors and receipts.
// A reservation is made before delivery; Unknown is deliberately never retried.
use std::collections::{HashMap, HashSet};
#[derive(Default)]
struct Host {
    cursors: HashMap<String, Cursor>,
    ended: HashMap<String, Status>,
    receipts: HashSet<(String, u64, String)>,
    sends: usize,
    completed: usize,
}
impl Host {
    fn consume(
        &mut self,
        grant: &Grant,
        again: &Grant,
        subscriptions: &[Subscription<'_>],
        event: &Observation<'_>,
        now: i64,
    ) {
        for sub in subscriptions {
            if self.ended.contains_key(sub.id) {
                continue;
            }
            let result = assess(grant, sub, self.cursors.get(sub.id), event, now);
            // The real host must recheck before both committing and sending.
            if !again.selected
                || !again.enabled
                || !again.binding_current
                || again.membership != sub.membership
            {
                continue;
            }
            if result.status == Status::Denied {
                continue;
            }
            self.cursors.insert(sub.id.to_string(), result.cursor);
            if result.status == Status::Completed {
                self.completed += 1;
            }
            if matches!(result.status, Status::Completed | Status::Expired) {
                self.ended.insert(sub.id.to_string(), result.status);
            }
            if let Some(n) = result.notice {
                if self.receipts.insert((n.target, n.membership, n.wait_id)) {
                    self.sends += 1;
                }
            }
        }
    }
}

#[test]
fn independent_host_consumes_interleaved_agreements_and_unknown_receipts_once() {
    let grant = Grant {
        selected: true,
        enabled: true,
        binding_current: true,
        membership: 4,
    };
    let subs = [
        Subscription {
            id: "timed",
            target: "A",
            membership: 4,
            until: Some(10),
            goal: None,
        },
        Subscription {
            id: "goal",
            target: "A",
            membership: 4,
            until: None,
            goal: Some("report"),
        },
        Subscription {
            id: "continuous",
            target: "A",
            membership: 4,
            until: None,
            goal: None,
        },
    ];
    let first = Observation {
        target: "A",
        membership: 4,
        sequence: 1,
        run: "one",
        phase: Phase::Waiting(Reason::Text),
        detail: "需要文字",
        wait_id: Some("w1"),
        verified_goal: None,
    };
    let mut host = Host::default();
    host.consume(&grant, &grant, &subs, &first, 9);
    host.consume(&grant, &grant, &subs, &first, 9); // Unknown receipt and identical replay.
    let changed = Observation {
        sequence: 2,
        detail: "修改过的文本",
        ..first
    };
    host.consume(&grant, &grant, &subs, &changed, 9);
    assert_eq!((host.sends, host.completed), (1, 0));
    let working = Observation {
        sequence: 3,
        run: "two",
        phase: Phase::Working,
        wait_id: None,
        ..first
    };
    host.consume(&grant, &grant, &subs, &working, 10);
    assert_eq!(host.ended.get("timed"), Some(&Status::Expired));
    assert!(!host.ended.contains_key("continuous"));
    host.consume(&grant, &grant, &subs, &first, 10); // old run cannot reopen interval.
    let wait = Observation {
        sequence: 4,
        run: "two",
        phase: Phase::Waiting(Reason::Native),
        detail: "需要审批",
        wait_id: Some("w2"),
        ..first
    };
    host.consume(&grant, &grant, &subs, &wait, 10);
    assert_eq!(host.sends, 2);
    let verified = Observation {
        sequence: 5,
        run: "two",
        verified_goal: Some("report"),
        ..wait
    };
    // Native approval cannot prove a goal.
    host.consume(&grant, &grant, &subs, &verified, 10);
    assert_eq!(host.completed, 0);
    let verified = Observation {
        sequence: 6,
        phase: Phase::Waiting(Reason::Text),
        ..verified
    };
    host.consume(&grant, &grant, &subs, &verified, 10);
    assert_eq!(host.completed, 1);
    assert_eq!(host.ended.get("goal"), Some(&Status::Completed));
    assert!(!host.ended.contains_key("continuous"));
    assert_eq!(host.sends, 2);
}

#[test]
fn removal_rejoin_revocation_and_rebind_never_replay_old_membership() {
    let grant = Grant {
        selected: true,
        enabled: true,
        binding_current: true,
        membership: 4,
    };
    let sub = Subscription {
        id: "a",
        target: "A",
        membership: 4,
        until: None,
        goal: None,
    };
    let event = Observation {
        target: "A",
        membership: 4,
        sequence: 1,
        run: "one",
        phase: Phase::Waiting(Reason::Text),
        detail: "等文字",
        wait_id: Some("w1"),
        verified_goal: None,
    };
    let mut host = Host::default();
    let revoked = Grant {
        selected: false,
        ..grant
    };
    host.consume(&grant, &revoked, std::slice::from_ref(&sub), &event, 0);
    assert_eq!(host.sends, 0);
    let rebound = Grant {
        binding_current: false,
        ..grant
    };
    host.consume(&rebound, &rebound, std::slice::from_ref(&sub), &event, 0);
    let rejoined = Grant {
        membership: 5,
        ..grant
    };
    host.consume(&rejoined, &rejoined, std::slice::from_ref(&sub), &event, 0);
    assert_eq!(host.sends, 0);
    let new_sub = Subscription {
        id: "b",
        membership: 5,
        ..sub
    };
    let new_event = Observation {
        membership: 5,
        ..event
    };
    host.consume(&rejoined, &rejoined, &[new_sub], &new_event, 0);
    assert_eq!(host.sends, 1);
}

#[test]
fn wrong_target_does_not_advance_cursor_or_notify() {
    let grant = Grant {
        selected: true,
        enabled: true,
        binding_current: true,
        membership: 4,
    };
    let sub = Subscription {
        id: "a",
        target: "A",
        membership: 4,
        until: None,
        goal: None,
    };
    let initial = Observation {
        target: "A",
        membership: 4,
        sequence: 1,
        run: "r",
        phase: Phase::Working,
        detail: "",
        wait_id: None,
        verified_goal: None,
    };
    let cursor = assess(&grant, &sub, None, &initial, 0).cursor;
    let wrong = Observation {
        target: "B",
        sequence: 2,
        phase: Phase::Waiting(Reason::Text),
        wait_id: Some("w"),
        ..initial
    };
    let result = assess(&grant, &sub, Some(&cursor), &wrong, 0);
    assert_eq!(result.status, Status::Denied);
    assert_eq!(result.cursor, cursor);
    assert_eq!(result.notice, None);
}

#[test]
fn changed_event_at_same_sequence_cannot_create_notice() {
    let grant = Grant {
        selected: true,
        enabled: true,
        binding_current: true,
        membership: 4,
    };
    let sub = Subscription {
        id: "a",
        target: "A",
        membership: 4,
        until: None,
        goal: None,
    };
    let initial = Observation {
        target: "A",
        membership: 4,
        sequence: 1,
        run: "r",
        phase: Phase::Working,
        detail: "原文",
        wait_id: None,
        verified_goal: None,
    };
    let cursor = assess(&grant, &sub, None, &initial, 0).cursor;
    let changed = Observation {
        phase: Phase::Waiting(Reason::Text),
        detail: "改文",
        wait_id: Some("new"),
        ..initial
    };
    let result = assess(&grant, &sub, Some(&cursor), &changed, 0);
    assert_eq!(result.cursor, cursor);
    assert_eq!(result.notice, None);
}
