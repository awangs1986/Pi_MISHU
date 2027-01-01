use mishu_inquiry::wechat::*;
use mishu_inquiry::{Directory, Target};

fn channel() -> ChannelAuthority {
    ChannelAuthority {
        authenticated: true,
        enabled: true,
        trusted_source: true,
        binding_matches: true,
    }
}
fn member() -> MemberAuthority {
    MemberAuthority {
        selected: true,
        grant_current: true,
    }
}
fn directory<'a>(targets: &'a [Target<'a>]) -> Directory<'a> {
    Directory {
        complete: true,
        targets,
    }
}

#[test]
fn original_text_opens_only_for_real_inquiry_and_hour_is_inclusive() {
    let targets = [Target {
        id: "a",
        title: "海港",
        selected: true,
    }];
    for (text, expected) in [
        ("海港进展如何？", true),
        ("收到海港的进度报告了。", false),
        ("不必问海港做到哪一步了", false),
        ("我关注的任务进展情况和下一步需要做什么", true),
    ] {
        let msg = UserMessage {
            id: "m",
            at: 1000,
            text,
            fresh_identity: true,
        };
        assert_eq!(
            accept(None, &channel(), &msg, 1000, directory(&targets)).is_some(),
            expected,
            "{text}"
        );
    }
    let msg = UserMessage {
        id: "a",
        at: 1000,
        text: "海港进展如何？",
        fresh_identity: true,
    };
    let w = accept(None, &channel(), &msg, 31000, directory(&targets)).unwrap();
    assert!(
        route(
            Some(&w),
            &channel(),
            &member(),
            "a",
            3_601_000,
            Delivery::Never,
            Delivery::Never
        )
        .wechat
    );
    assert!(
        !route(
            Some(&w),
            &channel(),
            &member(),
            "a",
            3_601_001,
            Delivery::Never,
            Delivery::Never
        )
        .wechat
    );
}

#[test]
fn independent_host_rebuilds_and_consumes_routes_with_durable_receipts() {
    let targets = [Target {
        id: "a",
        title: "海港",
        selected: true,
    }];
    let mut seen = std::collections::HashSet::new();
    let mut window = None;
    let mut receive = |id: &str, at, text: &str, received| {
        let fresh = seen.insert(id.to_owned());
        let msg = UserMessage {
            id,
            at,
            text,
            fresh_identity: fresh,
        };
        window = accept(
            window.as_ref(),
            &channel(),
            &msg,
            received,
            directory(&targets),
        );
    };
    receive("a", 1000, "海港进展如何？", 1000);
    receive("b", 3_001_000, "收到", 3_001_100);
    receive("a", 3_100_000, "海港进展如何？改文", 3_100_000);
    receive("late", 2000, "海港进展如何？", 3_100_000);
    drop(receive);
    let restored = window.clone().unwrap();
    assert_eq!(restored.last_user_at, 3_001_000);
    let mut secretary = 0;
    let mut wechat = 0;
    let mut deliver = |m: &MemberAuthority, c: &ChannelAuthority, s, w| {
        let r = route(Some(&restored), c, m, "a", 3_100_000, s, w);
        if r.secretary {
            secretary += 1;
        }
        if r.wechat {
            wechat += 1;
        }
    };
    deliver(&member(), &channel(), Delivery::Never, Delivery::Never);
    deliver(&member(), &channel(), Delivery::Sent, Delivery::Unknown);
    deliver(
        &MemberAuthority {
            grant_current: false,
            ..member()
        },
        &channel(),
        Delivery::Never,
        Delivery::Never,
    );
    deliver(
        &MemberAuthority {
            selected: false,
            ..member()
        },
        &channel(),
        Delivery::Never,
        Delivery::Never,
    );
    deliver(
        &member(),
        &ChannelAuthority {
            binding_matches: false,
            ..channel()
        },
        Delivery::Never,
        Delivery::Never,
    );
    assert_eq!((secretary, wechat), (2, 1));
}

#[test]
fn legacy_inquiry_corpus() {
    let targets = [
        Target {
            id: "a",
            title: "任务A",
            selected: true,
        },
        Target {
            id: "harbor",
            title: "海港",
            selected: true,
        },
    ];
    for text in [
        "任务A进展如何了",
        "请帮我查一下任务A进度咋样了",
        "任务A状态是什么样的",
        "海港做到哪一步了",
        "海港状态",
        "我关注的任务进展情况和下一步需要做什么",
    ] {
        assert!(inquiry(text, directory(&targets)), "{text}");
    }
    for text in [
        "请先不要问任务A进展如何了",
        "暂时不用查任务A进展如何？",
        "仅信息通知：任务A进展如何了",
        "以后叫我任务A进展",
        "批准复盘补问 0123456789ab",
        "不要复盘全部关注项",
    ] {
        assert!(!inquiry(text, directory(&targets)), "{text}");
    }
}

#[test]
fn reported_or_negated_request_does_not_open_window() {
    let targets = [Target {
        id: "harbor",
        title: "海港",
        selected: true,
    }];
    for text in [
        "他说不要问海港进度咋样了",
        "他说海港做到哪一步了",
        "请不要查海港状态是什么样的",
    ] {
        assert!(!inquiry(text, directory(&targets)), "{text}");
    }
}
