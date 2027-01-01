use mishu_inquiry::continuity::*;
use mishu_inquiry::Authority;

#[test]
fn next_brain_consumes_original_task_without_reexecution() {
    let authority = Authority {
        authenticated: true,
        enabled: true,
        trusted_source: true,
        selected: true,
        binding_matches: true,
        epoch_matches: true,
    };
    let snapshot = Snapshot {
        task_id: "task-1",
        original: "Review the commit",
        restrictions: &["No tests", "No deployment"],
        corrections: &[Entry {
            key: "scope",
            value: "Code only",
        }],
        facts: &[
            Entry {
                key: "scope",
                value: "Old scope",
            },
            Entry {
                key: "progress",
                value: "Review in progress",
            },
        ],
        supervision: "Watching original session",
        remaining_authority: "Read-only review",
        attempts_used: 1,
        consumed: false,
    };
    let view = next_turn(&authority, "task-1", &snapshot).unwrap();
    assert_eq!(view.original, "Review the commit");
    assert_eq!(view.restrictions, vec!["No tests", "No deployment"]);
    assert_eq!(
        view.facts,
        vec![Entry {
            key: "progress",
            value: "Review in progress"
        }]
    );
    assert_eq!(view.corrections[0].value, "Code only");
    assert_eq!(view.supervision, "Watching original session");
    assert_eq!(view.remaining_authority, "Read-only review");
    assert_eq!(view.attempts_used, 1);
}

#[test]
fn current_authority_and_single_consumption_gate_the_projection() {
    let mut a = Authority {
        authenticated: true,
        enabled: true,
        trusted_source: true,
        selected: true,
        binding_matches: true,
        epoch_matches: true,
    };
    let mut s = Snapshot {
        task_id: "task-1",
        original: "Review the commit",
        restrictions: &[],
        corrections: &[],
        facts: &[],
        supervision: "Watching",
        remaining_authority: "Review only",
        attempts_used: 2,
        consumed: false,
    };
    assert!(next_turn(&a, "other", &s).is_none());
    a.selected = false;
    assert!(next_turn(&a, "task-1", &s).is_none());
    a.selected = true;
    a.binding_matches = false;
    assert!(next_turn(&a, "task-1", &s).is_none());
    a.binding_matches = true;
    a.epoch_matches = false;
    assert!(next_turn(&a, "task-1", &s).is_none());
    a.epoch_matches = true;
    s.consumed = true;
    assert!(next_turn(&a, "task-1", &s).is_none());
    s.consumed = false;
    s.original = "password: example";
    assert!(next_turn(&a, "task-1", &s).is_none());
}

#[test]
fn synthetic_new_brain_reads_the_projected_next_turn_once() {
    let mut a = Authority {
        authenticated: true,
        enabled: true,
        trusted_source: true,
        selected: true,
        binding_matches: true,
        epoch_matches: true,
    };
    let mut s = Snapshot {
        task_id: "review",
        original: "Review commit A",
        restrictions: &["No tests", "No deployment"],
        corrections: &[Entry {
            key: "scope",
            value: "Code only",
        }],
        facts: &[Entry {
            key: "progress",
            value: "Two files reviewed",
        }],
        supervision: "Watching",
        remaining_authority: "Review only",
        attempts_used: 1,
        consumed: false,
    };
    // This synthetic consumer composes an answer from the actual projection, not UI history.
    let view = next_turn(&a, "review", &s).unwrap();
    let answer = format!(
        "{}; {}; {}; {}; {}; {}; {}",
        view.original,
        view.restrictions.join(", "),
        view.corrections[0].value,
        view.facts[0].value,
        view.supervision,
        view.remaining_authority,
        view.attempts_used
    );
    assert_eq!(answer, "Review commit A; No tests, No deployment; Code only; Two files reviewed; Watching; Review only; 1");
    s.consumed = true;
    assert!(next_turn(&a, "review", &s).is_none());
    s.consumed = false;
    a.trusted_source = false;
    assert!(next_turn(&a, "review", &s).is_none());
    a.trusted_source = true;
    a.authenticated = false;
    assert!(next_turn(&a, "review", &s).is_none());
    a.authenticated = true;
    a.enabled = false;
    assert!(next_turn(&a, "review", &s).is_none());
}
