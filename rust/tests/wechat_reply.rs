use mishu_inquiry::survey::{Member, ReplyReceipt, Scope, State};
use mishu_inquiry::wechat::{ChannelAuthority, Delivery, MemberAuthority, Window};
use mishu_inquiry::wechat_reply::*;
use mishu_inquiry::{Authority, Fact};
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
fn channel() -> ChannelAuthority {
    ChannelAuthority {
        authenticated: true,
        enabled: true,
        trusted_source: true,
        binding_matches: true,
    }
}
fn member<'a>(id: &'a str, epoch: u64) -> Member<'a> {
    Member {
        id,
        epoch,
        scope: Scope::Watching,
        selected: true,
        authority: auth(),
        fact: None,
        work: None,
        state: State::Sent,
    }
}
#[test]
fn host_consumes_interleaved_late_replies_with_separate_receipts() {
    let a = member("a", 1);
    let w = Window {
        id: "q1".into(),
        last_user_at: 1000,
    };
    let grant = MemberAuthority {
        selected: true,
        grant_current: true,
    };
    let context = Context {
        original_question: "q1",
        reply_question: "q1",
        original_target: "a",
        original_epoch: 1,
        original_binding_epoch: 1,
        current_binding_epoch: 1,
        window_id: "q1",
    };
    let out = route_reply(
        &context,
        &a,
        ReplyReceipt::NewVerified,
        Fact {
            text: "审核完成",
            truncated: false,
        },
        Some(&w),
        &channel(),
        &grant,
        2000,
        Delivery::Never,
        Delivery::Never,
    );
    let (mut sec, mut wx) = (0, 0);
    if out.secretary.is_some() {
        sec += 1;
    }
    if out.wechat.is_some() {
        wx += 1;
    }
    assert_eq!((sec, wx), (1, 1));
}

#[test]
fn late_reply_keeps_question_target_epoch_and_channel_boundaries() {
    let a = member("a", 1);
    let b = member("b", 1);
    let w = Window {
        id: "q1".into(),
        last_user_at: 1000,
    };
    let grant = MemberAuthority {
        selected: true,
        grant_current: true,
    };
    let base = || Context {
        original_question: "q1",
        reply_question: "q1",
        original_target: "a",
        original_epoch: 1,
        original_binding_epoch: 1,
        current_binding_epoch: 1,
        window_id: "q1",
    };
    let call = |ctx: &Context<'_>, m: &Member<'_>, ch: &ChannelAuthority, at, sr, wr, rr| {
        route_reply(
            ctx,
            m,
            rr,
            Fact {
                text: "审核完成",
                truncated: false,
            },
            Some(&w),
            ch,
            &grant,
            at,
            sr,
            wr,
        )
    };
    let ok = call(
        &base(),
        &a,
        &channel(),
        3_601_000,
        Delivery::Never,
        Delivery::Never,
        ReplyReceipt::NewVerified,
    );
    assert!(ok.secretary.is_some() && ok.wechat.is_some());
    let expired = call(
        &base(),
        &a,
        &channel(),
        3_601_001,
        Delivery::Never,
        Delivery::Never,
        ReplyReceipt::NewVerified,
    );
    assert!(expired.secretary.is_some() && expired.wechat.is_none());
    let unbound = ChannelAuthority {
        binding_matches: false,
        ..channel()
    };
    let r = call(
        &base(),
        &a,
        &unbound,
        2000,
        Delivery::Never,
        Delivery::Never,
        ReplyReceipt::NewVerified,
    );
    assert!(r.secretary.is_some() && r.wechat.is_none());
    let mut changed = base();
    changed.current_binding_epoch = 2;
    let r = call(
        &changed,
        &a,
        &channel(),
        2000,
        Delivery::Never,
        Delivery::Never,
        ReplyReceipt::NewVerified,
    );
    assert!(r.secretary.is_some() && r.wechat.is_none());
    for m in [&b, &member("a", 2)] {
        let r = call(
            &base(),
            m,
            &channel(),
            2000,
            Delivery::Never,
            Delivery::Never,
            ReplyReceipt::NewVerified,
        );
        assert!(r.secretary.is_none() && r.wechat.is_none());
    }
    let mut cross = base();
    cross.reply_question = "q2";
    let r = call(
        &cross,
        &a,
        &channel(),
        2000,
        Delivery::Never,
        Delivery::Never,
        ReplyReceipt::NewVerified,
    );
    assert!(r.secretary.is_none() && r.wechat.is_none());
    let r = call(
        &base(),
        &a,
        &channel(),
        2000,
        Delivery::Unknown,
        Delivery::Unknown,
        ReplyReceipt::NewVerified,
    );
    assert!(r.secretary.is_none() && r.wechat.is_none());
    let r = call(
        &base(),
        &a,
        &channel(),
        2000,
        Delivery::Never,
        Delivery::Never,
        ReplyReceipt::Replay,
    );
    assert!(r.secretary.is_none() && r.wechat.is_none());
}

#[test]
fn two_reviews_in_same_window_keep_separate_late_reports() {
    let a = member("a", 1);
    let b = member("b", 1);
    let w = Window {
        id: "window".into(),
        last_user_at: 1000,
    };
    let grant = MemberAuthority {
        selected: true,
        grant_current: true,
    };
    let ctx = |q, t| Context {
        original_question: q,
        reply_question: q,
        original_target: t,
        original_epoch: 1,
        original_binding_epoch: 1,
        current_binding_epoch: 1,
        window_id: "window",
    };
    let known = [Member {
        id: "a",
        epoch: 1,
        scope: Scope::Watching,
        selected: true,
        authority: auth(),
        fact: Some(Fact {
            text: "首报已完成",
            truncated: false,
        }),
        work: None,
        state: State::Sent,
    }];
    let mut secretary = Vec::new();
    let mut wechat = Vec::new();
    for q in ["q1:first", "q2:first"] {
        let rows = mishu_inquiry::survey::review("全局复盘", &known).unwrap();
        assert_eq!(rows[0].fact, Some("首报已完成"));
        secretary.push(q);
        wechat.push(q);
    }
    for (q, t, m) in [("q2", "b", &b), ("q1", "a", &a)] {
        let out = route_reply(
            &ctx(q, t),
            m,
            ReplyReceipt::NewVerified,
            Fact {
                text: "迟答",
                truncated: false,
            },
            Some(&w),
            &channel(),
            &grant,
            2000,
            Delivery::Never,
            Delivery::Never,
        );
        if out.secretary.is_some() {
            secretary.push(q);
        }
        if out.wechat.is_some() {
            wechat.push(q);
        }
    }
    assert_eq!(secretary, ["q1:first", "q2:first", "q2", "q1"]);
    assert_eq!(wechat, ["q1:first", "q2:first", "q2", "q1"]);
    let new_window = Window {
        id: "new-window".into(),
        last_user_at: 4_000_000,
    };
    let out = route_reply(
        &ctx("q1", "a"),
        &a,
        ReplyReceipt::NewVerified,
        Fact {
            text: "迟答",
            truncated: false,
        },
        Some(&new_window),
        &channel(),
        &grant,
        4_000_001,
        Delivery::Unknown,
        Delivery::Never,
    );
    assert!(out.secretary.is_none() && out.wechat.is_none());
    let replay = route_reply(
        &ctx("q1", "a"),
        &a,
        ReplyReceipt::Replay,
        Fact {
            text: "迟答",
            truncated: false,
        },
        Some(&w),
        &channel(),
        &grant,
        2000,
        Delivery::Never,
        Delivery::Never,
    );
    assert!(replay.secretary.is_none() && replay.wechat.is_none());
}
