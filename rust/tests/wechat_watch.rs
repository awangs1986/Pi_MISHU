use mishu_inquiry::watch::{self, Grant, Observation, Phase, Reason, Subscription};
use mishu_inquiry::wechat::{self, ChannelAuthority, Delivery, MemberAuthority, UserMessage};
use mishu_inquiry::wechat_watch::*;
use mishu_inquiry::{Directory, Target};
#[test]
fn asking_a_does_not_change_b_and_b_notice_reaches_both_channels() {
    let channel = ChannelAuthority {
        authenticated: true,
        enabled: true,
        trusted_source: true,
        binding_matches: true,
    };
    let targets = [Target {
        id: "a",
        title: "海港",
        selected: true,
    }];
    let msg = UserMessage {
        id: "q",
        at: 1000,
        text: "海港进展如何",
        fresh_identity: true,
    };
    let window = wechat::accept(
        None,
        &channel,
        &msg,
        1000,
        Directory {
            complete: true,
            targets: &targets,
        },
    )
    .unwrap();
    let g = Grant {
        selected: true,
        enabled: true,
        binding_current: true,
        membership: 1,
    };
    let sub = Subscription {
        id: "s",
        target: "b",
        membership: 1,
        until: None,
        goal: None,
    };
    let obs = Observation {
        target: "b",
        membership: 1,
        sequence: 1,
        run: "r",
        phase: Phase::Waiting(Reason::Native),
        detail: "等待确认",
        wait_id: Some("w"),
        verified_goal: None,
    };
    let assessment = watch::assess(&g, &sub, None, &obs, 1000);
    let notice = assessment.notice.as_ref().unwrap();
    let member = MemberAuthority {
        selected: true,
        grant_current: true,
    };
    let out = route_notice(
        notice,
        &g,
        "b",
        Some(&sub),
        Some(&window),
        &channel,
        &member,
        "q",
        2000,
        Delivery::Never,
        Delivery::Never,
    );
    let (mut sec, mut wx) = (0, 0);
    if out.secretary {
        sec += 1
    }
    if out.wechat {
        wx += 1
    }
    assert_eq!((sec, wx), (1, 1));
}

#[test]
fn boundary_revocation_and_replay_preserve_independent_destinations() {
    let channel = ChannelAuthority {
        authenticated: true,
        enabled: true,
        trusted_source: true,
        binding_matches: true,
    };
    let member = MemberAuthority {
        selected: true,
        grant_current: true,
    };
    let g = Grant {
        selected: true,
        enabled: true,
        binding_current: true,
        membership: 1,
    };
    let sub = Subscription {
        id: "s",
        target: "b",
        membership: 1,
        until: None,
        goal: None,
    };
    let obs = Observation {
        target: "b",
        membership: 1,
        sequence: 1,
        run: "r",
        phase: Phase::Waiting(Reason::Native),
        detail: "等待",
        wait_id: Some("w"),
        verified_goal: None,
    };
    let first = watch::assess(&g, &sub, None, &obs, 1000);
    let notice = first.notice.as_ref().unwrap();
    let repeat = watch::assess(&g, &sub, Some(&first.cursor), &obs, 2000);
    assert!(repeat.notice.is_none());
    let window = wechat::Window {
        id: "q".into(),
        last_user_at: 1000,
    };
    let send = |at, ch: &ChannelAuthority, grant: &Grant, s, w| {
        route_notice(
            notice,
            grant,
            "b",
            Some(&sub),
            Some(&window),
            ch,
            &member,
            "q",
            at,
            s,
            w,
        )
    };
    let (mut sec, mut wx) = (0, 0);
    for (at, ch, grant, s, w) in [
        (2000, &channel, &g, Delivery::Never, Delivery::Never),
        (3_601_000, &channel, &g, Delivery::Never, Delivery::Never),
        (3_601_001, &channel, &g, Delivery::Never, Delivery::Never),
        (2000, &channel, &g, Delivery::Unknown, Delivery::Unknown),
    ] {
        let r = send(at, ch, grant, s, w);
        if r.secretary {
            sec += 1
        }
        if r.wechat {
            wx += 1
        }
    }
    assert_eq!((sec, wx), (3, 2));
    let unbound = ChannelAuthority {
        binding_matches: false,
        ..channel
    };
    let r = send(2000, &unbound, &g, Delivery::Never, Delivery::Never);
    assert!(r.secretary && !r.wechat);
    let removed = Grant {
        selected: false,
        ..g
    };
    let r = send(2000, &channel, &removed, Delivery::Never, Delivery::Never);
    assert!(!r.secretary && !r.wechat);
    let r = watch::assess(&removed, &sub, None, &obs, 1000);
    assert!(r.notice.is_none());
}

#[test]
fn wrong_target_and_missing_agreement_never_send() {
    let g = Grant {
        selected: true,
        enabled: true,
        binding_current: true,
        membership: 1,
    };
    let s = Subscription {
        id: "s",
        target: "b",
        membership: 1,
        until: None,
        goal: None,
    };
    let o = Observation {
        target: "b",
        membership: 1,
        sequence: 1,
        run: "r",
        phase: Phase::Waiting(Reason::Native),
        detail: "等待",
        wait_id: Some("w"),
        verified_goal: None,
    };
    let a = watch::assess(&g, &s, None, &o, 1);
    let n = a.notice.as_ref().unwrap();
    let c = ChannelAuthority {
        authenticated: true,
        enabled: true,
        trusted_source: true,
        binding_matches: true,
    };
    let m = MemberAuthority {
        selected: true,
        grant_current: true,
    };
    for (target, sub) in [("other", Some(&s)), ("b", None)] {
        let r = route_notice(
            n,
            &g,
            target,
            sub,
            None,
            &c,
            &m,
            "q",
            1,
            Delivery::Never,
            Delivery::Never,
        );
        assert!(!r.secretary && !r.wechat);
    }
}

#[test]
fn notice_for_another_target_never_routes_to_either_channel() {
    let grant = Grant {
        selected: true,
        enabled: true,
        binding_current: true,
        membership: 1,
    };
    let sub = Subscription {
        id: "s",
        target: "b",
        membership: 1,
        until: None,
        goal: None,
    };
    let observation = Observation {
        target: "b",
        membership: 1,
        sequence: 1,
        run: "r",
        phase: Phase::Waiting(Reason::Text),
        detail: "等待",
        wait_id: Some("w"),
        verified_goal: None,
    };
    let mut notice = watch::assess(&grant, &sub, None, &observation, 1000)
        .notice
        .unwrap();
    notice.target = "other".into();
    let channel = ChannelAuthority {
        authenticated: true,
        enabled: true,
        trusted_source: true,
        binding_matches: true,
    };
    let member = MemberAuthority {
        selected: true,
        grant_current: true,
    };
    let window = wechat::Window {
        id: "q".into(),
        last_user_at: 1000,
    };
    let result = route_notice(
        &notice,
        &grant,
        "b",
        Some(&sub),
        Some(&window),
        &channel,
        &member,
        "q",
        2000,
        Delivery::Never,
        Delivery::Never,
    );
    assert!(!result.secretary && !result.wechat);
}
