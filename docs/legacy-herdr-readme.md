# Mishu Pi/Picode Plugin

Mishu is a low-noise secretary plugin for Pi/Picode. It combines asynchronous delegation through `pi-subagents`, deterministic Herdr Agent identity and role enforcement, automatic live Herdr discovery, durable Assignment/Notification Outbox recovery, bounded context composition, and fail-closed approval relay.

> **Production readiness:** the current version is not production-qualified. Cross-project development-Agent dispatch isolation and bounded Agent Handoff enforcement are P0-S release blockers; local P0–P4 tests do not override observed wrong-target dispatch or full-screen context pollution. See `docs/mishu-next-design.md` and ADR-0007/0008.

## Requirements

- Node.js 20+
- Pi/Picode compatible with `@earendil-works/pi-coding-agent` 0.84 APIs
- Optional: Herdr (`HERDR_ENV=1`) for watchdog and approval relay
- Optional: `pi-subagents` RPC extension for delegation

## Install

```bash
pi install /absolute/path/to/mishu
# or, after publication
pi install npm:@awang/mishu-picode-plugin
```

Run `/reload`, then `/mishu status` and `/mishu doctor`.

## Implemented coordination-kernel capabilities

- `HerdrAgentIdentityAuthority` binds every registered Herdr workspace role to its workspace, pane, Pi Session, writer process, and monotonically advancing epoch. Conversation history and prompt personas cannot change that identity.
- The model receives only a compact trusted role assertion. Session IDs, binding IDs, epochs, and writer leases stay local.
- `HerdrAssignmentTracker` persists authorized long-lived Agent work and its terminal Notification Outbox in Pi session entries, reconciles missing panes as `orphaned`, prevents duplicate live executors for the same task, and acknowledges notification delivery at most once.
- `MishuDelegationManager` retains the three-per-coordination/six-global budget, duplicate fingerprint protection, retry lineage, circuit breaker, and durable terminal notification replay.
- `herdr_supervisor action=instruct` requires `contactMode=information-only|authorized-execution`; authorized execution additionally requires `authorizationRef`. Stale sender or target Session epochs fail before Herdr receives a prompt.
- `ContextComposer` owns one bounded system-prompt seam. Trusted runtime identity is composed first; role, memory, recovered history, and live directory sources are independently budgeted and explicitly marked untrusted.
- `RoleCapabilityPolicy` and the Pi `tool_call` guard enforce role boundaries locally. External-effect and destructive operations require Authorization Evidence; destructive approval scope is limited to one execution.
- `ActivityPresenter` uses stable local notification identities and never equates terminal execution with verified business success.

## Production safety release block

Until P0-S passes and the owner explicitly approves release:

- development Agents are treated as being in Dispatch Quarantine for authorized execution;
- a target must match the registered Agent Role, workspace/pane, Pi Session, Binding Epoch, and canonical Project Scope;
- sender and receiver must independently attest the target before work begins;
- ambiguous, stale, similar-name, or wrong-project targets fail closed without fallback;
- Agent-to-Agent information must use a bounded structured Agent Handoff; full-screen, multi-screen, conversation-dump, and screenshot-as-text relays are invalid;
- large raw evidence belongs in a neutral Handoff Artifact and is read only in bounded ranges;
- a QA report alone cannot restore dispatch: separate owner approval is required.

## Continuity and Herdr recovery

Mishu is intentionally implemented only for the Pi/Picode extension runtime and Herdr-managed Agent panes. It does not introduce a separate orchestration platform or touch the existing WeChat gateway.

- `/mishu handoff [task summary]` writes a versioned Markdown handoff under `PICODE_MISHU_STATE_DIR/handoffs/`. It includes the current Pi session and a copyable `/mishu handoff` command, while redacting credentials and private keys.
- `/mishu recovery snapshot` stores the live Herdr Agent pane, workspace, cwd, status, revision, state-change sequence, and Pi session file.
- `/mishu recovery status` shows the latest recovery manifest.
- `/mishu recovery restore` recreates missing Herdr workspaces and starts the original Pi session file. Live Agents are not duplicated; unsupported or incomplete entries are reported as `orphaned`.
- The Watchdog periodically captures recovery state without waking the model or injecting routine notifications.
- `mishu_message` provides durable local structured text between Herdr/Pi Agents. Messages are persisted, deduplicated by `messageId`, acknowledged explicitly, and redacted. An `authorized-execution` message without Authorization Evidence is rejected rather than silently downgraded. It is the intended replacement for screenshot/full-terminal handoffs, but the current version has not yet proven that every contact path is forced through this rule; P0-S therefore remains open.

The message bus has a transport-neutral interface so a future LAN adapter can be added without changing the Pi/Herdr-facing message model; no network transport is included in this release.

## Configuration

Environment variables are supported for simple installations:

- `PICODE_MISHU_PLUGIN=0|1`
- `PICODE_MISHU_WORKSPACE_ID=wA`
- `PICODE_MISHU_RPC_TIMEOUT_MS=10000`
- `PICODE_MISHU_CIRCUIT_BREAKER_MS=60000`
- `PICODE_MISHU_MAX_DELEGATIONS_PER_TASK=3`
- `PICODE_MISHU_MAX_ACTIVE_DELEGATIONS=6`
- `PICODE_HERDR_WATCHDOG=0|1`
- `PICODE_HERDR_WATCHDOG_MS=300000`
- `PICODE_HERDR_WATCHDOG_POLL_MS=5000`
- `PICODE_MISHU_APPROVAL_TTL_MS=600000`
- `PICODE_MISHU_STATE_DIR=~/.local/state/mishu`
- `PICODE_MISHU_HANDOFF_MS=900000`
- `PICODE_MISHU_SNAPSHOT_MS=30000`
- `PICODE_MISHU_HANDOFF_RETENTION=20`
- `PICODE_MISHU_MESSAGE_MAX_CHARS=25000`

The current message maximum is compatibility behavior, not a production-safe handoff budget. P0-S targets a default inline budget of 4000 characters and an absolute ceiling of 8000; larger evidence must become a Handoff Artifact.

Programmatic users can pass typed config to `defaultMishuExtension({ config: ... })`.

Notifications default to `silent`: durable custom entries are written without waking the model. `next-turn` and `immediate` are opt-in modes.

## Commands

- `/mishu status` — readable runtime summary
- `/mishu config` — effective configuration
- `/mishu doctor` — dependency and workspace checks
- `/mishu-disable` — stop this extension instance

## Tools

`mishu_delegate` supports `dispatch`, `list/status`, `inspect`, `retry`, `steer`, `stop`, and `clear`. Dispatches serving one user task should share a stable `coordinationId`. Dispatches without one join the conservative `default` coordination. Mishu permits at most three active helpers per coordination and six active helpers globally, rejects an active duplicate with the same role/task/cwd, and keeps retry lineage without reviving the old terminal record.

`mishu_approval` supports pending `list`, audit `history`, and explicit `respond` with `once` or `deny`.

When Herdr is available, Mishu automatically refreshes a compact directory of live spaces/workspaces, agent names, pane IDs, statuses, projects, and working directories into each turn's system prompt. The cache expires after 15 seconds; control actions must still begin with `herdr_supervisor action=report` because pane IDs and statuses can change.

Authorized tasks sent through `herdr_supervisor action=instruct` are registered as Mishu-authored Herdr Assignments; information-only contact is never mistaken for work. The watchdog reports a tracked Assignment once when an observed `working`/`blocked` Agent settles to `idle`/`done`, includes bounded redacted output, and keeps unrelated Agents silent. Terminal status means execution settled and still requires result verification; it is not automatically reported as business success. Stagnation alerts also use the default immediate notification sink.

## Persistence and safety

Delegation and Herdr Assignment snapshots use Pi custom session entries and restore on reload. On session startup or reload, Mishu reads same-day top-level Pi session files for the current working directory; other projects, prior days, and nested sub-agent logs are excluded. A single `ContextComposer` then budgets the trusted identity assertion, `AGENTS.md`, sanitized `MEMO.md`, recovered history, and live Herdr directory instead of stacking independent unbounded hooks. Obvious credential values and private keys are replaced with `<REDACTED>`. Non-terminal tasks restored without a live attachment are marked `orphaned`. RPC unavailability opens a temporary circuit breaker. Approval prompts expire fail-closed and audit records omit full terminal evidence.

## Uninstall

```bash
pi remove /absolute/path/to/mishu
# or
pi remove npm:@awang/mishu-picode-plugin
```

Run `/reload` after removal.
