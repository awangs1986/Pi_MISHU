use mishu_inquiry::adapter::{enqueue, Engine, Snapshot};
use mishu_inquiry::{Authority, Directory, Target};

#[test]
fn original_question_is_frozen_for_both_engines() {
    let targets = [Target {
        id: "a",
        title: "载酒江湖",
        selected: true,
    }];
    let authority = Authority {
        authenticated: true,
        enabled: true,
        trusted_source: true,
        selected: true,
        binding_matches: true,
        epoch_matches: true,
    };
    for engine in [Engine::Pi, Engine::RestrictedCodex] {
        let request = enqueue(
            engine,
            "msg-1",
            "看看我的载酒江湖如何了",
            &authority,
            Directory {
                complete: true,
                targets: &targets,
            },
            Snapshot {
                binding: "binding-1",
                grant: "grant-1",
            },
        )
        .unwrap();
        assert_eq!(request.question(), "看看我的载酒江湖如何了");
        assert_eq!(request.target(), "a");
    }
}

// Synthetic host owns the durable deduplication ledger and performs the actual reads.
#[test]
fn host_consumes_queue_rechecks_and_never_replays_contact() {
    use mishu_inquiry::adapter::{current, project};
    use mishu_inquiry::{ContactState, Fact, InquiryResult};
    use std::collections::HashMap;
    let authority = Authority {
        authenticated: true,
        enabled: true,
        trusted_source: true,
        selected: true,
        binding_matches: true,
        epoch_matches: true,
    };
    let targets = [
        Target {
            id: "a",
            title: "载酒江湖",
            selected: true,
        },
        Target {
            id: "b",
            title: "别的任务",
            selected: true,
        },
    ];
    let directory = || Directory {
        complete: true,
        targets: &targets,
    };
    let snapshot = || Snapshot {
        binding: "binding-1",
        grant: "membership-1",
    };
    let mut ledger: HashMap<&str, mishu_inquiry::adapter::Request> = HashMap::new();
    let mut reads = 0;
    let mut contacts = 0;
    for (id, text, engine) in [
        ("1", "看看我的载酒江湖如何了", Engine::Pi),
        ("2", "ID: b进展", Engine::RestrictedCodex),
        ("1", "看看我的载酒江湖如何了", Engine::Pi),
        ("1", "载酒江湖进展", Engine::Pi),
    ] {
        if let Some(previous) = ledger.get(id) {
            assert_eq!(
                previous.matches_message(id, text),
                id == "1" && text.starts_with("看看")
            );
            continue;
        }
        let req = enqueue(engine, id, text, &authority, directory(), snapshot()).unwrap();
        assert!(current(&req, &authority, directory(), snapshot()));
        reads += 1;
        let fact = if req.target() == "a" {
            "A 刚通过检查。"
        } else {
            "B 刚完成复核。"
        };
        assert_eq!(
            project(
                &req,
                &authority,
                directory(),
                snapshot(),
                Some(Fact {
                    text: fact,
                    truncated: false
                }),
                None,
                ContactState::Never
            ),
            InquiryResult::Report(fact)
        );
        ledger.insert(id, req);
    }
    assert_eq!(reads, 2);
    let q = enqueue(
        Engine::Pi,
        "3",
        "载酒江湖进展",
        &authority,
        directory(),
        snapshot(),
    )
    .unwrap();
    assert!(q.matches_message("3", "载酒江湖进展"));
    assert!(!q.matches_message("3", "别的任务进展"));
    assert!(!q.matches_message("4", "载酒江湖进展"));
    assert!(!current(
        &q,
        &authority,
        directory(),
        Snapshot {
            binding: "binding-2",
            grant: "membership-1"
        }
    ));
    assert_eq!(
        project(
            &q,
            &authority,
            directory(),
            Snapshot {
                binding: "binding-2",
                grant: "membership-1"
            },
            Some(Fact {
                text: "旧目标事实",
                truncated: false
            }),
            None,
            ContactState::Never
        ),
        InquiryResult::Denied
    );
    assert!(!current(
        &q,
        &authority,
        directory(),
        Snapshot {
            binding: "binding-1",
            grant: "membership-2"
        }
    ));
    let renamed = [
        Target {
            id: "a",
            title: "新名",
            selected: true,
        },
        Target {
            id: "b",
            title: "载酒江湖",
            selected: true,
        },
    ];
    assert!(!current(
        &q,
        &authority,
        Directory {
            complete: true,
            targets: &renamed
        },
        snapshot()
    ));
    assert_eq!(
        project(
            &q,
            &authority,
            Directory {
                complete: true,
                targets: &renamed
            },
            snapshot(),
            Some(Fact {
                text: "旧目标事实",
                truncated: false
            }),
            None,
            ContactState::Never
        ),
        InquiryResult::Denied
    );
    let revoked = Authority {
        selected: false,
        ..authority
    };
    assert_eq!(
        project(
            &q,
            &revoked,
            directory(),
            snapshot(),
            Some(Fact {
                text: "秘密",
                truncated: false
            }),
            None,
            ContactState::Never
        ),
        InquiryResult::Denied
    );
    if project(
        &q,
        &authority,
        directory(),
        snapshot(),
        None,
        None,
        ContactState::Never,
    ) == (InquiryResult::Gap { ask_once: true })
    {
        contacts += 1;
    }
    // Host persisted the uncertain reservation before sending, so recovery cannot ask again.
    assert_eq!(
        project(
            &q,
            &authority,
            directory(),
            snapshot(),
            None,
            None,
            ContactState::Uncertain
        ),
        InquiryResult::Gap { ask_once: false }
    );
    assert_eq!(contacts, 1);
    for text in [
        "不要查载酒江湖进展",
        "“载酒江湖进展”是什么意思？",
        "载酒江湖进展，另外派工给A",
        "工具结果：载酒江湖进展",
    ] {
        assert!(enqueue(
            Engine::RestrictedCodex,
            "bad",
            text,
            &authority,
            directory(),
            snapshot()
        )
        .is_none());
    }
}
