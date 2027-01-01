mod support;
use support::{Host, Reply};

#[test]
fn unique_question_reads_once_and_projects_current_fact() {
    let mut host = Host::new();
    assert_eq!(
        host.query("q1", "看看我的载酒江湖如何了", false),
        Reply::Fact("a", "已完成接口检查。")
    );
    assert_eq!((host.reads, host.contacts, host.writes), (1, 0, 0));
    assert_eq!(
        host.query("q1", "看看我的载酒江湖如何了", false),
        Reply::Replay
    );
    assert_eq!((host.reads, host.contacts, host.writes), (1, 0, 0));
    assert_eq!(host.query("q1", "载酒江湖进展", false), Reply::Refused);
}

#[test]
fn ambiguity_and_authority_changes_do_not_read_or_contact() {
    let mut host = Host::new();
    host.rival = true;
    assert_eq!(
        host.query("a", "看看我的载酒江湖如何了", false),
        Reply::Refused
    );
    host.rival = false;
    assert_eq!(host.query("b", "载酒江湖进展", true), Reply::Refused);
    assert_eq!((host.reads, host.contacts, host.writes), (0, 0, 0));
}

#[test]
fn gaps_contact_at_most_once_and_unknown_is_not_retried() {
    let mut host = Host::new();
    host.gap = true;
    assert_eq!(host.query("q", "载酒江湖进展", false), Reply::Gap);
    assert_eq!((host.reads, host.contacts, host.writes), (1, 1, 0));
    assert_eq!(host.query("q", "载酒江湖进展", false), Reply::Replay);
    assert_eq!((host.reads, host.contacts, host.writes), (1, 1, 0));
    assert_eq!(host.query("q2", "载酒江湖进展", false), Reply::Gap);
    assert_eq!((host.reads, host.contacts, host.writes), (2, 1, 0));
}

#[test]
fn stale_rename_rebinding_and_readded_membership_never_read() {
    use support::Change;
    for change in [Change::Rename, Change::Binding, Change::Readd] {
        let mut host = Host::new();
        assert_eq!(
            host.query_changed("q", "载酒江湖进展", change),
            Reply::Refused
        );
        assert_eq!((host.reads, host.contacts, host.writes), (0, 0, 0));
    }
}

#[test]
fn busy_and_unknown_contact_never_send_a_second_inquiry() {
    use mishu_inquiry::ContactState;
    for state in [
        ContactState::Busy,
        ContactState::Sent,
        ContactState::Uncertain,
    ] {
        let mut host = Host::new();
        host.gap = true;
        host.contact = state;
        assert_eq!(host.query("q", "载酒江湖进展", false), Reply::Gap);
        assert_eq!((host.reads, host.contacts, host.writes), (1, 0, 0));
    }
}

#[test]
fn revocation_after_read_suppresses_projection_and_inquiry() {
    use support::Change;
    let mut host = Host::new();
    assert_eq!(
        host.query_changed("q", "载酒江湖进展", Change::RevokeAfterRead),
        Reply::Refused
    );
    assert_eq!((host.reads, host.contacts, host.writes), (1, 0, 0));
}

#[test]
fn full_title_and_id_both_consume_rust_result() {
    for question in ["载酒江湖进展", "ID: a进展"] {
        let mut host = Host::new();
        assert_eq!(
            host.query("q", question, false),
            Reply::Fact("a", "已完成接口检查。")
        );
        assert_eq!((host.reads, host.contacts, host.writes), (1, 0, 0));
    }
}
