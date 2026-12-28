# 0.5.0-r1.1 (unpublished candidate)

- Keep quoted or bracketed refusals and “不要执行任何动作” from authorizing dispatch. Preserve restrictions on individual steps verbatim.
- Add the dependency-free TypeScript roster and single-target progress rules as `./core`.
- Add opt-in Coffee V2 protocol 1 to the Pi entry with a read-only current-turn tool. Host retains identity, grants, deduplication and native reads.
- Pin Pi 1.6.0 and the Coffee V2 Harness 0.3.5 development archive. Keep the old manager protocol separate.

# 0.4.0-experience.1 (candidate)

- Add opt-in private memory management and source-bound remember/correct/forget with fresh transient context.
- Add exact-source evidence lookup, ordinary persistent decision cards, unified collaboration progress and explicitly bounded information follow-ups.
- Expose known native usage and unknown coverage separately, with durable auxiliary reservations and idempotent recovery.
- Add tool-isolated native memory candidate preview/adoption and a separately enabled idle incremental mode with bounded batches and saved cursors.
- Keep product policy in this independent package; the matching Server 0.48 candidate owns authentication, persistence, native execution and Browser controls.
- Preserve the current Pi Chat-only secretary boundary. Other engines remain independently authorized targets. This candidate does not activate production services.

# 0.3.0-manager.5

- Treat 72 hours as default directory presentation only. Explicit exact-ID lookup and setup can select older available conversations.
- Add a native Pi setup ID entry even with an empty recent list; cancellation does not save, existing contact/permission confirmation remains.
- Host exact-ID validation and Codex Browser lookup require the matching Server update; no authorization or history is restored by age.

# 0.3.0-manager.4

- Move MISHU product policy out of Server into a pure, typed host-policy package export; keep Host execution and durable state in Server.
- Preserve native capability guidance, MCP schema, quick replies and default rules; add plain-Node no-Pi initialization coverage.
- Make this repository canonical for the approved secretary-experience SPEC and research. These future features are not implemented by this release.

## 0.3.0-manager.2

- Cancel read-visibility selection without saving contacts or permissions; one final setup confirmation.
- Permit quoting verified earlier same-task user instructions without repeated confirmation; maintain Host checks.
- Pair with the reviewed Host manager transaction, exact confirmation and durable event/dedup repairs.

# Changelog

## pi-coffee-mishu 0.3.0-manager.3 — 2026-10-09 candidate

- Validate native Pi 1.1.0 and extend the reviewed peer range through 1.1 while keeping 1.2 unreviewed. Preserve the latest manager/tracking, setup cancellation and same-task authorization behavior.
- Update shared schema and patched source-map dependencies. No production activation or source downgrade to the obsolete 0.1.7 candidate.

## pi-coffee-mishu 0.3.0-manager.1

Requires pi-coffee-server with the MISHU manager (fix/mishu-review + manager patch). Older Hosts keep working with the 0.2 behaviour (see compatibility).

- **Two tiers.** Tier 1 is the Host's deterministic watchdog, rules engine, to-do panel and keyword responder (zero model tokens). Tier 2 (this model) runs only when the user writes something that is not an exact keyword, and then receives a bounded Host digest (≤1500 chars) and to-do list (≤1200 chars) as untrusted `<watch-data>`.
- **Fast keyword replies** (`input` hook): plain short Web prompts such as 进度 / 哪些在跑 / 等我处理 / 看看 N / 停 N / 取消 N / 确认 CODE are answered by the Host and shown as a `mishu-quick` message without a model turn. Stop/cancel always need a second message with a one-time code. Anything else goes to the model unchanged.
- **Manager view**: new model actions `overview`, `events`, `peek` (≤10 entries, ≤600 chars each, untrusted), `panel` (list only) and `queue` (list; cancel/move with the user's quote). New commands `/mishu-todo` (clear/snooze to-do items, user-only) and `/mishu-overview`.
- **Host-issued authorization**: the model parameter `authorizationRef` is replaced by `authorizationQuote`, a verbatim excerpt of the user's current message. On a manager Host it is sent as `{version:2, authorization:{quote}}` and verified against a credential the Host issued for that exact message; on an older Host it is sent as the v1 `authorizationRef`.
- `/mishu-setup` asks whether the secretary may see a read-only overview of all conversations (manager Hosts only; default no).

## Plugin review follow-up (included in 0.3.0-manager.1)

- Tell the model to disclose clipped replies (`truncated`, `latestReplyTruncated`, inbox `truncated`) and mark them in task headlines; treat missing `latestReplyTruncated` as unverified only when a `latestReply` exists.
- Keep `status.tracking.error` when counters are missing or invalid.
- `/mishu-history` keeps notes from every page and stops on non-advancing or excessive pagination.
- Show the Host dispatch states `running`/`settled` (and any unknown state) instead of hiding them.
- Explain information-only setup when dispatch is refused; require a current run for task-browser observation.
- Stop repeating the tool description inside the transient identity; hide raw JSON parser text.
- Make receiver-admission tests hermetic (temporary Project Scope instead of `/home/example/mishu`).

## pi-coffee-mishu 0.2.0-tracking.2

- Verify and omit matching redundant target identities for existing-task get/observe/update/stop/dispatch operations using fresh scoped task and current configuration evidence. Reject stale, empty, conflicting and unknown fields without changing Host authorization or stable operation/run identity.
- Clarify observe arguments so natural follow-up reaches Host admission without repeated retries or setup.

## pi-coffee-mishu 0.2.0-tracking.1

- Add durable task registration, observation, corrections and stop controls through the scoped Host interface. Successful observation ends the foreground turn; the Host owns subsequent events.
- Add explicit, default-off `/mishu-notifications`, bounded report status and `/mishu-report`. Report runs cannot inherit execution authority, and report delivery remains separate from task completion or user acceptance.
- Show engine-specific online observation and recovery limits. Reliable correlated dispatch remains Pi-only; other engines retain their native permissions and supported message interfaces.
- Add `/mishu-history` to explicitly view and restore historical text without restoring contacts, task subscriptions or execution grants. Restored notes are human-viewable, not automatic model memory.
- Preserve native Pi/Harness compatibility, existing incremental setup, natural authorization guidance and ordinary unselected Chat. This prerelease requires the matching Server tracking candidate; production activation is separate.

## pi-coffee-mishu 0.1.6

- Treat ordinary direct task instructions as authorization for that scope; retain valid same-task grants across follow-ups without requiring a second confirmation phrase.
- Send explicitly requested diagnosis/testing/fixing as authorized execution instead of silently downgrading it to information-only contact.
- Ask about genuinely missing target/scope/capability or unresolved consequential risk; preserve current user corrections, native permission UI, setup, exact bindings and Host enforcement.
- Deliver this guidance through existing transient native context and tool descriptions, including conversations containing old repeated-confirmation replies. No new automatic execution hook or background behavior.

## pi-coffee-mishu 0.1.5

- Guide explicit progress inquiries through exact configured targets, information-only delivery, receipts and a truthful report. Directory idle status is not substantive project progress.
- Continue once after a short action announcement with zero MISHU tool attempts; repeated announcements settle with a visible unfinished warning. No attempted tool is replayed.
- Wait briefly for replies to messages accepted during the current request, with one shared 12-second polling budget, cancellation and authorization rechecks. Older receipts do not start a wait; no background watcher is added.
- Keep identity and correction transient. Native Pi persists a fixed, hidden audit marker to make the one continuation runnable; it contains no user text or authorization and is filtered out of provider context.

## pi-coffee-mishu 0.1.4

- Restore the original warm, attentive secretary personality and default Chinese address; the user's latest name/language/tone preferences take precedence.
- Keep greetings and ordinary conversation natural; explain model names, access limits and protocol fields only when relevant, while preserving truthful state and authorization checks.
- Carry fixed, bounded personality in the existing transient native context, including disabled/unknown coordination; load no legacy memory or operational policies.

## pi-coffee-mishu 0.1.3

- Prefill repeated setup from Host-validated existing exact bindings; add and remove contacts incrementally without losing other choices.
- Retain previously approved contacts beyond the recent-selection window while excluding archived, unavailable or replaced bindings.
- Preserve explicit mode/final confirmation and cancellation without saving changes; keep selected Chat identity from 0.1.2.

## pi-coffee-mishu 0.1.2

- Give a selected Pi Chat an explicit MISHU secretary identity and its actual disabled, enabled, or unavailable coordination state through native Pi's transient context hook.
- Preserve Chat's zero-system behavior, explicit setup permissions, and ordinary unselected Chat. Replace the identity per request without persisting it or accumulating stale authority in history.
- Verify real Pi/Harness provider payloads in both load orders, setup/disable, unavailable Host, deselection, and unchanged native history.

## pi-coffee-mishu 0.1.1

- Show concise Chinese command confirmations and status instead of raw configuration JSON.
- Include project names when available in target selection and avoid repeating IDs used as titles; retain exact IDs for selection and native binding checks.

## pi-coffee-mishu 0.1.0

- Fork the MISHU history into an independent PI Coffee package with an isolated Coffee entry.
- Require coffee-menu selection plus interactive `/mishu-setup` for the current Pi Chat.
- Coordinate explicitly selected existing conversations through a scoped Host capability, with separate information-only and authorized-execution messages.
- Poll durable Host receipts explicitly, fence exact native bindings, and revoke tools when disabled.
- Preserve legacy Herdr code under `./legacy` without starting it in PI Coffee.
- Target Pi 1.0.2 and use the public Harness 0.3.2 Chat-tool registration API.

## 0.3.0

- Add versioned Markdown handoff generation with atomic writes, retention, recovery commands, and credential redaction.
- Add Herdr/Pi Agent recovery snapshots with session identity persistence, idempotent restore, and orphan reporting.
- Add silent periodic recovery capture through the Watchdog and Pi commands for handoff and recovery status/snapshot/restore.
- Add durable local structured text messaging between Herdr-managed Pi Agents with deduplication, ACKs, history, and fail-closed authorization semantics.

## Unreleased

- Withdraw the production-completion claim for P0–P4 after observed wrong-target development-Agent dispatch and full-screen Agent handoffs; introduce the P0-S production release block.
- Record default-deny development-Agent dispatch, exact Project Scope, two-sided Target Attestation, and owner-approved release from Dispatch Quarantine in ADR-0007.
- Record bounded structured Agent Handoffs and neutral Handoff Artifact references in place of screen copies and conversation dumps in ADR-0008.
- Implement substantial P0–P4 coordination-kernel capabilities with deterministic Herdr Agent Runtime Identity, workspace role registry, Session/epoch fencing, and exclusive live writers; production completion remains blocked until P0-S passes.
- Add durable Herdr Assignments and Notification Outbox replay, missing-pane orphan reconciliation, exact-once terminal acknowledgements, and one-live-executor protection.
- Require explicit `information-only` or `authorized-execution` Agent Contact labels; require Authorization Evidence for execution and reject stale sender/target identities locally.
- Compose trusted identity, role, memory, recovered history, and live directory through one bounded context seam with untrusted-source isolation.
- Enforce role capabilities and action consequences in Pi `tool_call`; external effects fail closed without Authorization Evidence and destructive approvals are one-shot only.
- Standardize delegation and Assignment presentation without claiming business success from a terminal runtime state.
- Replay pending temporary-delegation notifications after reload while preserving budgets, duplicate protection, retry lineage, and circuit breaker behavior.

## 0.2.0

- Default delegation and approval notifications to low-noise delivery.
- Persist delegation records and recover unfinished work as orphaned after reload.
- Add RPC circuit breaker, role routing, inspect/retry/steer/clear task controls.
- Add approval TTL, fail-closed expiry, duplicate-response protection, and audit history.
- Add effective configuration, readable status, doctor command, and publishable package metadata.

## 0.1.0

- Initial Pi extension entry, lifecycle management, delegation bridge, Herdr watchdog, and approval relay.
