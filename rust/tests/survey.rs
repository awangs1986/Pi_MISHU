use mishu_inquiry::survey::{self, Member, ReplyReceipt, Scope, State};
use mishu_inquiry::{Authority, Fact};
fn authority(ok: bool) -> Authority {
    Authority {
        authenticated: ok,
        enabled: ok,
        trusted_source: ok,
        selected: ok,
        binding_matches: ok,
        epoch_matches: ok,
    }
}

#[test]
fn global_review_reports_known_and_proposes_one_scoped_question() {
    let members = [
        Member {
            id: "a",
            epoch: 1,
            scope: Scope::OnDemand,
            selected: true,
            authority: authority(true),
            fact: Some(Fact {
                text: "完成设计，下一步评审",
                truncated: false,
            }),
            work: None,
            state: State::Never,
        },
        Member {
            id: "b",
            epoch: 2,
            scope: Scope::Watching,
            selected: true,
            authority: authority(true),
            fact: None,
            work: None,
            state: State::Never,
        },
        Member {
            id: "c",
            epoch: 1,
            scope: Scope::Excluded,
            selected: false,
            authority: authority(false),
            fact: Some(Fact {
                text: "secret",
                truncated: false,
            }),
            work: None,
            state: State::Never,
        },
    ];
    let report = survey::review("全局复盘", &members).unwrap();
    assert_eq!(report.len(), 2);
    assert_eq!(report[0].fact, Some("完成设计，下一步评审"));
    assert!(!report[0].ask_once);
    assert!(report[1].ask_once);
}

#[test]
fn interleaved_late_answers_remain_scoped_and_stale_replies_are_rejected() {
    let member = Member {
        id: "a",
        epoch: 2,
        scope: Scope::OnDemand,
        selected: true,
        authority: authority(true),
        fact: None,
        work: None,
        state: State::Sent,
    };
    assert_eq!(
        survey::late_reply(
            "q1",
            "q1",
            "a",
            2,
            &member,
            ReplyReceipt::NewVerified,
            Fact {
                text: "已完成评审",
                truncated: false
            }
        ),
        Some("已完成评审")
    );
    assert_eq!(
        survey::late_reply(
            "q1",
            "q2",
            "a",
            2,
            &member,
            ReplyReceipt::NewVerified,
            Fact {
                text: "已完成评审",
                truncated: false
            }
        ),
        None
    );
    assert_eq!(
        survey::late_reply(
            "q1",
            "q1",
            "a",
            1,
            &member,
            ReplyReceipt::NewVerified,
            Fact {
                text: "已完成评审",
                truncated: false
            }
        ),
        None
    );
    assert_eq!(
        survey::late_reply(
            "q1",
            "q1",
            "b",
            2,
            &member,
            ReplyReceipt::NewVerified,
            Fact {
                text: "已完成评审",
                truncated: false
            }
        ),
        None
    );
}
#[test]
fn compound_requests_and_unauthorized_targets_do_not_create_contact() {
    let members = [Member {
        id: "x",
        epoch: 1,
        scope: Scope::Watching,
        selected: true,
        authority: authority(false),
        fact: Some(Fact {
            text: "private",
            truncated: false,
        }),
        work: None,
        state: State::Never,
    }];
    assert!(survey::review("全局复盘并安排工作", &members).is_none());
    assert!(survey::review("不要全局复盘", &members).is_none());
    assert!(survey::review("全局复盘", &members).unwrap().is_empty());
}

#[test]
fn independent_host_consumes_review_and_keeps_contact_read_only() {
    // Synthetic records and a host-owned counter stand in for bounded Host facts.
    let facts = [
        ("a", Some("设计已完成；下一步评审；等待小组；状态工作中")),
        ("b", None),
        ("c", Some("不应读取")),
    ];
    let selected = ["a", "b"];
    let mut reads = Vec::new();
    let mut members = Vec::new();
    for (id, fact) in facts {
        let allowed = selected.contains(&id);
        if allowed {
            reads.push(id);
        }
        members.push(Member {
            id,
            epoch: 1,
            scope: if allowed {
                Scope::OnDemand
            } else {
                Scope::Excluded
            },
            selected: allowed,
            authority: authority(allowed),
            fact: if allowed {
                fact.map(|text| Fact {
                    text,
                    truncated: false,
                })
            } else {
                None
            },
            work: None,
            state: State::Never,
        });
    }
    let report = survey::review("全局复盘", &members).unwrap();
    let mut information_questions = Vec::new();
    for row in &report {
        if row.ask_once && !row.needs_batch_approval {
            information_questions.push(row.id);
        }
    }
    assert_eq!(reads, ["a", "b"]);
    assert_eq!(
        report[0].fact,
        Some("设计已完成；下一步评审；等待小组；状态工作中")
    );
    assert_eq!(information_questions, ["b"]);
    members[1].state = State::Sent;
    assert!(survey::late_reply(
        "q1",
        "q1",
        "b",
        1,
        &members[1],
        ReplyReceipt::NewVerified,
        Fact {
            text: "已收到评审意见",
            truncated: false
        }
    )
    .is_some());
}

#[test]
fn batch_review_never_offers_unapproved_starts() {
    let members = ["a", "b"].map(|id| Member {
        id,
        epoch: 1,
        scope: Scope::Watching,
        selected: true,
        authority: authority(true),
        fact: None,
        work: None,
        state: State::Never,
    });
    let rows = survey::review("全局复盘", &members).unwrap();
    assert!(rows.iter().all(|r| !r.ask_once && r.needs_batch_approval));
}

#[test]
fn interleaved_receipts_require_sent_current_authority_and_no_replay() {
    let mut m = Member {
        id: "a",
        epoch: 2,
        scope: Scope::Watching,
        selected: true,
        authority: authority(true),
        fact: None,
        work: None,
        state: State::Sent,
    };
    let check = |m: &Member<'_>, original: &str, reply_id: &str, epoch, receipt| {
        survey::late_reply(
            original,
            reply_id,
            "a",
            epoch,
            m,
            receipt,
            Fact {
                text: "评审完成",
                truncated: false,
            },
        )
    };
    assert_eq!(
        check(&m, "q1", "q1", 2, ReplyReceipt::NewVerified),
        Some("评审完成")
    );
    assert_eq!(
        check(&m, "q2", "q2", 2, ReplyReceipt::NewVerified),
        Some("评审完成")
    );
    assert_eq!(check(&m, "q1", "q2", 2, ReplyReceipt::NewVerified), None);
    assert_eq!(check(&m, "q1", "q1", 2, ReplyReceipt::Replay), None);
    assert_eq!(check(&m, "q1", "q1", 2, ReplyReceipt::Unknown), None);
    assert_eq!(check(&m, "q1", "q1", 1, ReplyReceipt::NewVerified), None);
    m.selected = false;
    assert_eq!(check(&m, "q1", "q1", 2, ReplyReceipt::NewVerified), None);
    m.selected = true;
    m.authority = authority(false);
    assert_eq!(check(&m, "q1", "q1", 2, ReplyReceipt::NewVerified), None);
    m.authority = authority(true);
    m.state = State::Never;
    assert_eq!(check(&m, "q1", "q1", 2, ReplyReceipt::NewVerified), None);
    m.state = State::Uncertain;
    assert_eq!(check(&m, "q1", "q1", 2, ReplyReceipt::NewVerified), None);
}

#[test]
fn host_consumes_two_interleaved_reports_and_appends_only_new_receipts() {
    let mut member = Member {
        id: "a",
        epoch: 4,
        scope: Scope::OnDemand,
        selected: true,
        authority: authority(true),
        fact: Some(Fact {
            text: "设计完成；下一步评审；等待小组；状态工作中",
            truncated: false,
        }),
        work: None,
        state: State::Sent,
    };
    let first = survey::review("全局复盘", std::slice::from_ref(&member)).unwrap();
    assert_eq!(
        first[0].fact,
        Some("设计完成；下一步评审；等待小组；状态工作中")
    );
    let mut reports = vec![];
    for (question, reply_question, receipt) in [
        ("q1", "q1", ReplyReceipt::NewVerified),
        ("q2", "q2", ReplyReceipt::NewVerified),
        ("q1", "q1", ReplyReceipt::Replay),
    ] {
        if let Some(text) = survey::late_reply(
            question,
            reply_question,
            "a",
            4,
            &member,
            receipt,
            Fact {
                text: "评审完成",
                truncated: false,
            },
        ) {
            reports.push((question, text));
        }
    }
    assert_eq!(reports, [("q1", "评审完成"), ("q2", "评审完成")]);
    member.epoch = 5; // Removed and added again.
    assert!(survey::late_reply(
        "q1",
        "q1",
        "a",
        4,
        &member,
        ReplyReceipt::NewVerified,
        Fact {
            text: "迟答",
            truncated: false
        }
    )
    .is_none());
    member.authority = authority(false); // Revoked between reading and replying.
    assert!(survey::late_reply(
        "q2",
        "q2",
        "a",
        5,
        &member,
        ReplyReceipt::NewVerified,
        Fact {
            text: "迟答",
            truncated: false
        }
    )
    .is_none());
}

#[test]
fn host_reserves_stable_receipt_before_showing_late_answer() {
    use std::collections::HashSet;
    let member = Member {
        id: "a",
        epoch: 3,
        scope: Scope::Watching,
        selected: true,
        authority: authority(true),
        fact: None,
        work: None,
        state: State::Sent,
    };
    let reserved = std::sync::Mutex::new(HashSet::new());
    let mut visible = Vec::new();
    for message_id in ["msg-1", "msg-1"] {
        let receipt = if reserved.lock().unwrap().insert(message_id) {
            ReplyReceipt::NewVerified
        } else {
            ReplyReceipt::Replay
        };
        if let Some(text) = survey::late_reply(
            "q1",
            "q1",
            "a",
            3,
            &member,
            receipt,
            Fact {
                text: "评审完成",
                truncated: false,
            },
        ) {
            visible.push(text);
        }
    }
    assert_eq!(visible, ["评审完成"]);
}
