use mishu_inquiry::task_memory::{decide, Action, Context, Target};
#[test]
fn recall_requires_current_authority_and_exact_needed_target() {
    let targets = [Target {
        id: "A",
        title: "海港",
        selected: true,
    }];
    let mut ctx = Context {
        authenticated: true,
        enabled: true,
        trusted: true,
        binding_current: true,
        epoch_current: true,
        targets: &targets,
    };
    assert_eq!(
        decide(&ctx, "海港的验收码是什么？"),
        Action::Recall {
            id: "A".into(),
            key: "验收码".into()
        }
    );
    assert_eq!(decide(&ctx, "早上好"), Action::None);
    ctx.epoch_current = false;
    assert_eq!(decide(&ctx, "海港的验收码是什么？"), Action::None);
}
#[test]
fn synthetic_host_retains_or_deletes_without_resurrecting_reports() {
    use mishu_inquiry::task_memory::{lifecycle, project, Effect, Event, Receipt};
    use std::fs;
    for retain in [true, false] {
        let path =
            std::env::temp_dir().join(format!("mishu-memory-{}-{retain}", std::process::id()));
        fs::write(&path, "蓝帆-47").unwrap();
        let mut targets = [Target {
            id: "A",
            title: "海港",
            selected: true,
        }];
        fn context<'a>(targets: &'a [Target<'a>]) -> Context<'a> {
            Context {
                authenticated: true,
                enabled: true,
                trusted: true,
                binding_current: true,
                epoch_current: true,
                targets,
            }
        }
        let request = decide(&context(&targets), "海港的验收码是什么？");
        assert_eq!(
            project(
                &context(&targets),
                &request,
                &Receipt {
                    id: "A",
                    key: "验收码",
                    value: "蓝帆-47",
                    revision_matches: true
                }
            ),
            Some("蓝帆-47")
        );
        assert_eq!(lifecycle(Event::Removed), Effect::StopAndAskDelete);
        targets[0].selected = false;
        assert_eq!(
            lifecycle(Event::Report {
                selected: false,
                current_generation: true
            }),
            Effect::SuppressReport
        );
        assert_eq!(
            decide(&context(&targets), "海港的验收码是什么？"),
            Action::None
        );
        assert_eq!(
            project(
                &context(&targets),
                &request,
                &Receipt {
                    id: "A",
                    key: "验收码",
                    value: "蓝帆-47",
                    revision_matches: false
                }
            ),
            None
        );
        match lifecycle(Event::Disposition { delete: !retain }) {
            Effect::DeleteFile => fs::remove_file(&path).unwrap(),
            Effect::KeepFile => (),
            _ => panic!("unexpected disposition"),
        }
        targets[0].selected = true;
        assert_eq!(
            lifecycle(Event::Report {
                selected: true,
                current_generation: false
            }),
            Effect::SuppressReport
        );
        let read = fs::read_to_string(&path).ok();
        assert_eq!(read.as_deref(), if retain { Some("蓝帆-47") } else { None });
        assert_eq!(decide(&context(&targets), "早上好"), Action::None);
        if retain {
            fs::remove_file(path).unwrap();
        }
    }
}
#[test]
fn rejects_ambiguous_targets_and_old_receipts() {
    use mishu_inquiry::task_memory::{project, Receipt};
    let targets = [
        Target {
            id: "A",
            title: "海港",
            selected: true,
        },
        Target {
            id: "B",
            title: "海港",
            selected: false,
        },
    ];
    let ctx = Context {
        authenticated: true,
        enabled: true,
        trusted: true,
        binding_current: true,
        epoch_current: true,
        targets: &targets,
    };
    assert_eq!(decide(&ctx, "海港的验收码是什么？"), Action::None);
    let action = decide(&ctx, "A的验收码是什么？");
    assert_eq!(
        project(
            &ctx,
            &action,
            &Receipt {
                id: "B",
                key: "验收码",
                value: "灯塔-82",
                revision_matches: true
            }
        ),
        None
    );
    assert_eq!(
        project(
            &ctx,
            &action,
            &Receipt {
                id: "A",
                key: "验收码",
                value: "蓝帆-47",
                revision_matches: false
            }
        ),
        None
    );
    assert_eq!(decide(&ctx, "不要回忆A的验收码"), Action::None);
    assert_eq!(decide(&ctx, "A的进度是什么？"), Action::None);
    assert_eq!(
        decide(&ctx, "记住A的验收码是蓝帆-47"),
        Action::Save {
            id: "A".into(),
            key: "验收码".into(),
            value: "蓝帆-47".into()
        }
    );
}
#[test]
fn host_stops_reports_asks_disposition_and_rejects_old_generation() {
    use mishu_inquiry::task_memory::{lifecycle, Effect, Event};
    assert_eq!(lifecycle(Event::Removed), Effect::StopAndAskDelete);
    assert_eq!(
        lifecycle(Event::Disposition { delete: true }),
        Effect::DeleteFile
    );
    assert_eq!(
        lifecycle(Event::Disposition { delete: false }),
        Effect::KeepFile
    );
    assert_eq!(
        lifecycle(Event::Report {
            selected: false,
            current_generation: true
        }),
        Effect::SuppressReport
    );
    assert_eq!(
        lifecycle(Event::Report {
            selected: true,
            current_generation: false
        }),
        Effect::SuppressReport
    );
    assert_eq!(
        lifecycle(Event::Report {
            selected: true,
            current_generation: true
        }),
        Effect::AllowReport
    );
}
#[test]
fn polite_recall_keeps_the_full_target() {
    let targets = [Target {
        id: "A",
        title: "海港",
        selected: true,
    }];
    let ctx = Context {
        authenticated: true,
        enabled: true,
        trusted: true,
        binding_current: true,
        epoch_current: true,
        targets: &targets,
    };
    assert_eq!(
        decide(&ctx, "请问海港的验收码是什么？"),
        Action::Recall {
            id: "A".into(),
            key: "验收码".into()
        }
    );
}
