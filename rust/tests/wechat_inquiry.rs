use mishu_inquiry::wechat_inquiry::*;
use mishu_inquiry::{Authority, ContactState, Directory, Fact, Target};
fn auth() -> Authority {
    Authority {
        authenticated: true,
        enabled: true,
        trusted_source: true,
        selected: true,
        binding_matches: true,
        epoch_matches: true,
    }
}
fn request<'a>(text: &'a str) -> Request<'a> {
    Request {
        id: "m1",
        text,
        fresh: true,
        binding_epoch: 1,
        target_epoch: 7,
    }
}
#[test]
fn host_only_reads_and_sends_matching_original_and_current_target() {
    let targets = [Target {
        id: "a",
        title: "海港",
        selected: true,
    }];
    let d = || Directory {
        complete: true,
        targets: &targets,
    };
    let a = auth();
    let r = request("海港进展如何");
    let ticket = match begin(&a, d(), &r) {
        Start::Read(t) => t,
        _ => panic!("not read"),
    };
    assert_eq!(ticket.target_id(), "a");
    let mut reads = 0;
    let mut sends = 0;
    reads += 1;
    if let Reply::Report(t) = finish(
        &a,
        &ticket,
        &r,
        d(),
        Some(Fact {
            text: "已完成审核",
            truncated: false,
        }),
        ContactState::Never,
        Receipt::Never,
    ) {
        assert_eq!(t, "已完成审核");
        sends += 1;
    }
    assert_eq!((reads, sends), (1, 1));
    assert!(matches!(
        finish(
            &a,
            &ticket,
            &r,
            d(),
            None,
            ContactState::Never,
            Receipt::Unknown
        ),
        Reply::Ignore
    ));
    assert!(matches!(
        finish(
            &a,
            &ticket,
            &r,
            d(),
            None,
            ContactState::Never,
            Receipt::Sent
        ),
        Reply::Ignore
    ));
    let changed = request("海港进度");
    assert!(matches!(
        finish(
            &a,
            &ticket,
            &changed,
            d(),
            None,
            ContactState::Never,
            Receipt::Never
        ),
        Reply::Ignore
    ));
    let added = Request {
        target_epoch: 8,
        ..r
    };
    assert!(matches!(
        finish(
            &a,
            &ticket,
            &added,
            d(),
            None,
            ContactState::Never,
            Receipt::Never
        ),
        Reply::Ignore
    ));
    let renamed = [Target {
        id: "a",
        title: "新名",
        selected: true,
    }];
    assert!(matches!(
        finish(
            &a,
            &ticket,
            &r,
            Directory {
                complete: true,
                targets: &renamed
            },
            None,
            ContactState::Never,
            Receipt::Never
        ),
        Reply::Ignore
    ));
    let unselected = [Target {
        id: "a",
        title: "海港",
        selected: false,
    }];
    assert!(matches!(
        finish(
            &a,
            &ticket,
            &r,
            Directory {
                complete: true,
                targets: &unselected
            },
            None,
            ContactState::Never,
            Receipt::Never
        ),
        Reply::Ignore
    ));
    let revoked = Authority {
        selected: false,
        ..auth()
    };
    assert!(matches!(
        finish(
            &revoked,
            &ticket,
            &r,
            d(),
            None,
            ContactState::Never,
            Receipt::Never
        ),
        Reply::Ignore
    ));
}

#[test]
fn id_forged_sender_missing_fact_and_replay_are_scoped() {
    let targets = [
        Target {
            id: "a",
            title: "海港",
            selected: true,
        },
        Target {
            id: "b",
            title: "未选",
            selected: false,
        },
    ];
    let d = || Directory {
        complete: true,
        targets: &targets,
    };
    let a = auth();
    let r = request("ID:a进展");
    let ticket = match begin(&a, d(), &r) {
        Start::Read(t) => t,
        _ => panic!("id should resolve"),
    };
    assert_eq!(ticket.target_id(), "a");
    assert!(matches!(
        finish(
            &a,
            &ticket,
            &r,
            d(),
            None,
            ContactState::Never,
            Receipt::Never
        ),
        Reply::Gap { ask_once: true }
    ));
    assert!(matches!(
        finish(
            &a,
            &ticket,
            &r,
            d(),
            None,
            ContactState::Uncertain,
            Receipt::Never
        ),
        Reply::Gap { ask_once: false }
    ));
    let fake = Authority {
        trusted_source: false,
        ..auth()
    };
    assert!(matches!(begin(&fake, d(), &r), Start::Ignore));
    assert!(matches!(
        finish(
            &fake,
            &ticket,
            &r,
            d(),
            None,
            ContactState::Never,
            Receipt::Never
        ),
        Reply::Ignore
    ));
    let replay = Request { fresh: false, ..r };
    assert!(matches!(begin(&a, d(), &replay), Start::Ignore));
    assert!(matches!(
        finish(
            &a,
            &ticket,
            &replay,
            d(),
            None,
            ContactState::Never,
            Receipt::Never
        ),
        Reply::Ignore
    ));
    for text in [
        "未选进展如何",
        "不要查海港进展",
        "他说海港进展如何",
        "派工给海港进展如何",
    ] {
        assert!(
            !matches!(begin(&a, d(), &request(text)), Start::Read(_)),
            "{text}"
        );
    }
}
