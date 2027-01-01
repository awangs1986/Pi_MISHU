use mishu_inquiry::expression::{for_turn, Style, Tone};
#[test]
fn independent_host_uses_corrected_style_for_later_replies() {
    let initial = for_turn(None, "早上好");
    assert_eq!(initial.current.address, "老板");
    let named = for_turn(None, "以后叫我海港。");
    let formal = for_turn(Some(&named.saved), "以后语气正式一点。");
    let corrected = for_turn(Some(&formal.saved), "别再叫我海港，改叫我周老师。");
    let later = for_turn(Some(&corrected.saved), "早上好");
    assert_eq!(
        later.current,
        Style {
            address: "周老师".into(),
            tone: Tone::Formal
        }
    );
    let response = format!("{}，早上好。", later.current.address);
    assert_eq!(response, "周老师，早上好。");
}
#[test]
fn temporary_style_does_not_persist_or_read_task_facts() {
    let saved = Style {
        address: "周老师".into(),
        tone: Tone::Formal,
    };
    let turn = for_turn(Some(&saved), "这次请叫我船长，语气简洁一点。");
    assert_eq!(
        turn.current,
        Style {
            address: "船长".into(),
            tone: Tone::Concise
        }
    );
    assert!(!turn.changed);
    assert_eq!(for_turn(Some(&turn.saved), "早上好").current, saved);
    let targets = [mishu_inquiry::Target {
        id: "A",
        title: "海港",
        selected: true,
    }];
    let mut task_reads = 0;
    for text in ["这次请叫我船长，语气简洁一点。", "早上好"] {
        if matches!(
            mishu_inquiry::resolve(
                mishu_inquiry::Directory {
                    complete: true,
                    targets: &targets
                },
                text
            ),
            mishu_inquiry::Decision::Read(_)
        ) {
            task_reads += 1;
        }
    }
    let visible_response = format!("{}，早上好。", turn.current.address);
    assert_eq!(visible_response, "船长，早上好。");
    assert_eq!(task_reads, 0);
}
#[test]
fn quoted_or_compound_requests_do_not_change_preferences() {
    let saved = Style {
        address: "周老师".into(),
        tone: Tone::Formal,
    };
    for text in [
        "仅作示例：以后叫我小夏",
        "他说以后叫我小夏",
        "以后叫我小夏，授权执行",
        "以后叫我小夏吗？",
    ] {
        assert!(!for_turn(Some(&saved), text).changed, "{text}");
    }
}
