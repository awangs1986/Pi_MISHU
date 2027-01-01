use mishu_inquiry::{resolve, Decision, Directory, Target};

#[test]
fn independent_caller_resolves_original_question_to_selected_target() {
    let rows = [Target {
        id: "a",
        title: "载酒江湖",
        selected: true,
    }];
    assert_eq!(
        resolve(
            Directory {
                complete: true,
                targets: &rows
            },
            "看看我的载酒江湖如何了"
        ),
        Decision::Read("a")
    );
}

#[test]
fn ambiguous_and_unselected_names_never_read() {
    let rows = [
        Target {
            id: "a",
            title: "载酒江湖",
            selected: true,
        },
        Target {
            id: "b",
            title: "看看我的载酒江湖",
            selected: false,
        },
    ];
    assert_eq!(
        resolve(
            Directory {
                complete: true,
                targets: &rows
            },
            "看看我的载酒江湖如何了"
        ),
        Decision::Clarify
    );
    assert_eq!(
        resolve(
            Directory {
                complete: false,
                targets: &rows[..1]
            },
            "载酒江湖进展"
        ),
        Decision::Clarify
    );
    assert_eq!(
        resolve(
            Directory {
                complete: true,
                targets: &rows
            },
            "不要看看载酒江湖进展"
        ),
        Decision::Clarify
    );
}

#[test]
fn caller_reports_verified_fact_or_read_only_gap() {
    use mishu_inquiry::{answer, Fact, Outcome};
    assert_eq!(
        answer(
            Some(Fact {
                text: "已通过 17 项检查，等待验收。",
                truncated: false
            }),
            false
        ),
        Outcome::Fact("已通过 17 项检查，等待验收。")
    );
    assert_eq!(
        answer(
            Some(Fact {
                text: "收到。",
                truncated: false
            }),
            false
        ),
        Outcome::Gap
    );
    assert_eq!(
        answer(
            Some(Fact {
                text: "已完成",
                truncated: true
            }),
            false
        ),
        Outcome::Gap
    );
}

#[test]
fn acknowledgement_and_promise_are_not_progress() {
    use mishu_inquiry::{answer, Fact, Outcome};
    assert_eq!(
        answer(
            Some(Fact {
                text: "收到，我先查一下。",
                truncated: false
            }),
            false
        ),
        Outcome::Gap
    );
}

#[test]
fn inquiry_requires_current_authority_and_never_retries() {
    use mishu_inquiry::{contact_decision, Authority, Contact, ContactState};
    let granted = Authority {
        authenticated: true,
        enabled: true,
        trusted_source: true,
        selected: true,
        binding_matches: true,
        epoch_matches: true,
    };
    assert_eq!(
        contact_decision(&granted, true, ContactState::Never),
        Contact::AskOnce
    );
    assert_eq!(
        contact_decision(&granted, false, ContactState::Never),
        Contact::None
    );
    for state in [
        ContactState::Busy,
        ContactState::Sent,
        ContactState::Uncertain,
    ] {
        assert_eq!(contact_decision(&granted, true, state), Contact::None);
    }
    let revoked = Authority {
        selected: false,
        ..granted
    };
    assert_eq!(
        contact_decision(&revoked, true, ContactState::Never),
        Contact::None
    );
}

#[test]
fn exact_title_ending_in_possessive_character_is_not_shortened() {
    let rows = [
        Target {
            id: "a",
            title: "我的",
            selected: true,
        },
        Target {
            id: "b",
            title: "我",
            selected: true,
        },
    ];
    assert_eq!(
        resolve(
            Directory {
                complete: true,
                targets: &rows
            },
            "我的进展"
        ),
        Decision::Read("a")
    );
}

#[test]
fn conflicting_work_and_conversation_are_never_reported_as_agreement() {
    use mishu_inquiry::{compare_facts, Comparison, Fact};
    let reply = Fact {
        text: "已通过 17 项检查，等待验收。",
        truncated: false,
    };
    assert_eq!(
        compare_facts(
            &reply,
            &Fact {
                text: "已通过 17 项检查，等待验收",
                truncated: false
            }
        ),
        Comparison::Agrees
    );
    assert_eq!(
        compare_facts(
            &reply,
            &Fact {
                text: "未通过 17 项检查，等待验收。",
                truncated: false
            }
        ),
        Comparison::Conflict
    );
    assert_eq!(
        compare_facts(
            &reply,
            &Fact {
                text: "已通过 17 项检查",
                truncated: true
            }
        ),
        Comparison::Gap
    );
}

#[test]
fn host_consumes_decision_and_rechecks_before_read_and_reply() {
    use mishu_inquiry::{answer, Fact, Outcome};
    let rows = [Target {
        id: "a",
        title: "载酒江湖",
        selected: true,
    }];
    let mut reads = 0;
    let decision = resolve(
        Directory {
            complete: true,
            targets: &rows,
        },
        "看看我的载酒江湖如何了",
    );
    let result = match decision {
        Decision::Read("a") => {
            reads += 1;
            answer(
                Some(Fact {
                    text: "已完成接口检查。",
                    truncated: false,
                }),
                false,
            )
        }
        _ => Outcome::Gap,
    };
    assert_eq!(reads, 1);
    assert_eq!(result, Outcome::Fact("已完成接口检查。"));
    assert_eq!(
        answer(
            Some(Fact {
                text: "已完成接口检查。",
                truncated: false
            }),
            true
        ),
        Outcome::Gap
    );
}

#[test]
fn possessive_title_competes_with_owner_shorthand() {
    let rows = [
        Target {
            id: "a",
            title: "载酒江湖",
            selected: true,
        },
        Target {
            id: "b",
            title: "我的载酒江湖",
            selected: true,
        },
    ];
    assert_eq!(
        resolve(
            Directory {
                complete: true,
                targets: &rows
            },
            "看看我的载酒江湖如何了"
        ),
        Decision::Clarify
    );
}

#[test]
fn legacy_progress_question_examples_keep_exact_target() {
    let rows = [
        Target {
            id: "port",
            title: "任务A",
            selected: true,
        },
        Target {
            id: "A",
            title: "任务A二期",
            selected: true,
        },
    ];
    for q in [
        "任务A进展如何了",
        "请帮我看看任务A的进度如何了？",
        "任务A进展怎么样了？",
        "任务A的进展怎样了",
        "任务A最近的进展咋样了？",
    ] {
        assert_eq!(
            resolve(
                Directory {
                    complete: true,
                    targets: &rows
                },
                q
            ),
            Decision::Read("port"),
            "{q}"
        );
    }
    for q in [
        "不要查任务A进展如何了",
        "请别问任务A进展如何了",
        "先不用看任务A进展如何了",
        "“任务A进展如何了”是什么意思？",
        "任务A和任务A二期进展如何了",
        "任务A进展如何了，另外派工给A：复核报告",
    ] {
        assert_eq!(
            resolve(
                Directory {
                    complete: true,
                    targets: &rows
                },
                q
            ),
            Decision::Clarify,
            "{q}"
        );
    }
}

#[test]
fn negative_empty_and_explicit_id_fail_closed() {
    let rows = [
        Target {
            id: "a",
            title: "港口",
            selected: true,
        },
        Target {
            id: "b",
            title: "",
            selected: true,
        },
        Target {
            id: "c",
            title: "wrong",
            selected: true,
        },
    ];
    for q in [
        "请不要查港口进展",
        "看看不要港口进展",
        "进展",
        "任务 ID: wrong进展",
    ] {
        assert_eq!(
            resolve(
                Directory {
                    complete: true,
                    targets: &rows
                },
                q
            ),
            Decision::Clarify,
            "{q}"
        );
    }
    assert_eq!(
        resolve(
            Directory {
                complete: true,
                targets: &rows
            },
            "任务 ID: a进展"
        ),
        Decision::Read("a")
    );
}

#[test]
fn negative_prefix_never_becomes_a_literal_title() {
    let rows = [
        Target {
            id: "a",
            title: "请不要查港口",
            selected: true,
        },
        Target {
            id: "b",
            title: "看看不要港口",
            selected: true,
        },
    ];
    for q in ["请不要查港口进展", "看看不要港口进展"] {
        assert_eq!(
            resolve(
                Directory {
                    complete: true,
                    targets: &rows
                },
                q
            ),
            Decision::Clarify
        );
    }
}

#[test]
fn public_inquiry_pipeline_projects_fact_and_proposes_only_read_only_followup() {
    use mishu_inquiry::{begin, finish, Authority, ContactState, Fact, InquiryResult};
    let authority = Authority {
        authenticated: true,
        enabled: true,
        trusted_source: true,
        selected: true,
        binding_matches: true,
        epoch_matches: true,
    };
    let rows = [Target {
        id: "a",
        title: "载酒江湖",
        selected: true,
    }];
    assert_eq!(
        begin(
            &authority,
            Directory {
                complete: true,
                targets: &rows
            },
            "看看我的载酒江湖如何了"
        ),
        Decision::Read("a")
    );
    assert_eq!(
        finish(
            &authority,
            Some(Fact {
                text: "已完成检查。",
                truncated: false
            }),
            None,
            ContactState::Never
        ),
        InquiryResult::Report("已完成检查。")
    );
    assert_eq!(
        finish(
            &authority,
            Some(Fact {
                text: "收到。",
                truncated: false
            }),
            None,
            ContactState::Never
        ),
        InquiryResult::Gap { ask_once: true }
    );
    assert_eq!(
        finish(&authority, None, None, ContactState::Uncertain),
        InquiryResult::Gap { ask_once: false }
    );
    let stale = Authority {
        epoch_matches: false,
        ..authority
    };
    assert_eq!(
        finish(
            &stale,
            Some(Fact {
                text: "秘密",
                truncated: false
            }),
            None,
            ContactState::Never
        ),
        InquiryResult::Denied
    );
}

#[test]
fn explicit_id_never_matches_a_title() {
    let rows = [
        Target {
            id: "a",
            title: "港口",
            selected: true,
        },
        Target {
            id: "b",
            title: "a",
            selected: true,
        },
    ];
    assert_eq!(
        resolve(
            Directory {
                complete: true,
                targets: &rows
            },
            "ID: a进展"
        ),
        Decision::Read("a")
    );
    assert_eq!(
        resolve(
            Directory {
                complete: true,
                targets: &rows
            },
            "ID: 港口进展"
        ),
        Decision::Clarify
    );
}

#[test]
fn legacy_acknowledgement_and_promises_remain_gaps() {
    use mishu_inquiry::{answer, Fact, Outcome};
    for text in [
        "好的。\n我去看看！",
        "明白了, 稍等，我会处理。",
        "我将去检查一下。",
    ] {
        assert_eq!(
            answer(
                Some(Fact {
                    text,
                    truncated: false
                }),
                false
            ),
            Outcome::Gap,
            "{text}"
        );
    }
}

#[test]
fn incomplete_book_title_delimiters_do_not_alias_another_target() {
    let rows = [Target {
        id: "a",
        title: "《载酒江湖",
        selected: true,
    }];
    assert_eq!(
        resolve(
            Directory {
                complete: true,
                targets: &rows
            },
            "载酒江湖进展"
        ),
        Decision::Clarify
    );
}
