use mishu_inquiry::{adapter::Snapshot, intervention::*, Authority};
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
fn grant() -> Grant<'static> {
    Grant {
        explicit: true,
        message: "message-1",
        target: "target-1",
        plan: "plan-1",
        plan_text: "审代码；不跑测试，不上线",
        problem: "dependency",
        binding: "binding-1",
        generation: "grant-1",
    }
}
fn snap() -> Snapshot<'static> {
    Snapshot {
        binding: "binding-1",
        grant: "grant-1",
    }
}
fn stop() -> Stop<'static> {
    Stop {
        target: "target-1",
        plan: "plan-1",
        problem: "dependency",
        native_approval: false,
    }
}
#[derive(Default)]
struct Host {
    received: Vec<String>,
    spent: bool,
}
impl Host {
    fn run(&mut self, a: &Authority, g: Option<&Grant<'_>>, s: &Stop<'_>) {
        let receipt = if self.spent {
            Receipt::Unknown
        } else {
            Receipt::Never
        };
        if let Decision::Attempt { work, .. } = decide(a, snap(), g, s, receipt) {
            self.spent = true; // atomic reservation precedes the synthetic delivery
            self.received.push(work);
        }
    }
}
#[test]
fn explicit_one_time_authorization_results_in_one_attempt() {
    let mut host = Host::default();
    host.run(&auth(), Some(&grant()), &stop());
    host.run(&auth(), Some(&grant()), &stop());
    assert_eq!(host.received.len(), 1);
}
#[test]
fn default_and_native_approval_only_report() {
    let mut host = Host::default();
    host.run(&auth(), None, &stop());
    let mut native = stop();
    native.native_approval = true;
    host.run(&auth(), Some(&grant()), &native);
    assert_eq!(host.received.len(), 0);
}
#[test]
fn changed_plan_target_problem_or_authority_never_attempts() {
    let mut host = Host::default();
    let mut s = stop();
    s.plan = "other";
    host.run(&auth(), Some(&grant()), &s);
    s = stop();
    s.target = "other";
    host.run(&auth(), Some(&grant()), &s);
    s = stop();
    s.problem = "other";
    host.run(&auth(), Some(&grant()), &s);
    let mut a = auth();
    a.epoch_matches = false;
    host.run(&a, Some(&grant()), &stop());
    assert_eq!(host.received.len(), 0);
}
#[test]
fn revoke_between_proposal_and_delivery_prevents_receipt() {
    let g = grant();
    let s = stop();
    let a = auth();
    assert!(matches!(
        decide(&a, snap(), Some(&g), &s, Receipt::Never),
        Decision::Attempt { .. }
    ));
    let mut revoked = auth();
    revoked.epoch_matches = false;
    let mut host = Host::default();
    host.run(&revoked, Some(&g), &s);
    assert_eq!(host.received.len(), 0);
}
#[test]
fn receipt_survives_brain_switch_and_recovery() {
    let g = grant();
    let s = stop();
    let a = auth();
    let mut host = Host::default();
    host.run(&a, Some(&g), &s);
    // Host reloads durable state after switching brain or restoring the queue.
    let mut restored = Host {
        received: host.received,
        spent: host.spent,
    };
    restored.run(&a, Some(&g), &s);
    assert_eq!(restored.received.len(), 1);
    assert_eq!(
        decide(&a, snap(), Some(&g), &s, Receipt::Unknown),
        Decision::ReturnToUser
    );
}
#[test]
fn synthetic_recipient_gets_original_plan_and_constraints() {
    let mut host = Host::default();
    host.run(&auth(), Some(&grant()), &stop());
    assert_eq!(host.received.len(), 1);
    let work = &host.received[0];
    assert!(work.contains("审代码；不跑测试，不上线"));
    assert!(work.contains("dependency"));
    assert!(work.contains("不得跳过验收"));
    assert!(work.contains("不得转派"));
}

#[test]
fn grant_without_explicit_authorization_only_reports() {
    let mut g = grant();
    g.explicit = false;
    assert_eq!(
        decide(&auth(), snap(), Some(&g), &stop(), Receipt::Never),
        Decision::Report
    );
    let mut host = Host::default();
    host.run(&auth(), Some(&g), &stop());
    assert!(host.received.is_empty());
}
