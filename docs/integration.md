# Coffee V2 · foreground progress protocol 1

The new path requires an explicit Host selection of `pi-coffee-mishu@0.5.0-r1.1`, `MISHU_HOST_API_VERSION === 1`, the default Pi entry, and `PI_COFFEE_MISHU_PROTOCOL=1` in the secretary's dedicated Pi Chat process. An unrecognized protocol leaves the extension inactive. An absent variable selects only the original Host contract documented below. Do not load this extension in ordinary Chat or Work. Pi and Harness are optional peers when only the core is used.

The Host supplies `PI_COFFEE_MISHU_URL` and `PI_COFFEE_MISHU_TOKEN` for this process. The extension captures them privately and removes them from the process environment. Requests use the original authenticated loopback POST transport, without redirects or automatic retries. Never put these values in settings, logs, saved prompts or tool fields. A request may be cancelled or time out. Failure is not permission to retry.

| Request body to /api/mishu/runtime | Response |
| --- | --- |
| `{action:"status",schemaVersion:1}` | `{schemaVersion:1,selected,enabled,revision,targets:[{id,title}]}` containing only valid selected target identities |
| `{action:"progress",schemaVersion:1,question}` | `{schemaVersion:1,revision,target:{id,title},entries:[{role:"user" or "assistant",at,text}],truncated?,gap?,contact?}` or a refusal |
| `{action:"assignment",schemaVersion:1,question}` | `{schemaVersion:1,revision,id,state,nativeConfirmed?,supervised?}` for one explicit assignment, withdrawal or receipt request, or a refusal |

The original foreground prompt is the only question source. The Host proves the current user turn and binding and resolves the question against **all** eligible identities, including unselected names for disambiguation. It checks membership again before reading and releasing evidence. It owns stable request identity, duplicate suppression, revision changes, and denial on account, payload, permission or binding mismatch. No provider argument can request a read. An ordinary greeting does not fetch evidence. An exact named progress question permits one investigation. First check current conversation and work evidence. Only a verified gap permits one Host-controlled, tool-free inquiry in the original conversation. The `mishu` tool accepts only `{action:"progress"}` and shows the already obtained result after another status check. The tool cannot initiate an inquiry, answer a native approval or issue a new task.

The transient Pi context projects the last six dated user/assistant entries, up to 1600 characters each. It flags clipped evidence and treats all record text as untrusted. The adapter omits binding details and unrecognized fields, drops pending evidence on a changed revision and suppresses old tool records in later provider contexts. The latest verified lookup can support a follow-up while its target and roster revision are still current. A new progress question ends that context before target resolution, including an ambiguous name, refusal or timeout. The previous lookup and follow-ups that could repeat it stay out of subsequent model input. Restart, withdrawal and binding changes also invalidate that context. The user's displayed transcript stays intact. Any already sent provider request cannot be recalled.

## Portable core

`pi-coffee-mishu/core` exports ESM and declarations from `src/core.ts`. It has no external dependencies, timers, storage, network, or host initialization. Input arrays are read-only. All identifiers belong to the caller's authenticated account.

| Export | Caller's responsibility |
| --- | --- |
| `recentTargets(rows, selectedIds?)` | Provide eligible rows and numeric lastCommunicationAt in milliseconds. The core takes the ten most recent distinct IDs with stable ID ties, then prepends live selections in their saved order. An overlap never pulls in an eleventh recent conversation. |
| `validSelection(selectedIds)` | Pass the user's final checked IDs. Up to ten different IDs are permitted. Empty is valid for clearing an existing roster. The Host validates identity syntax, source, binding, revision and explicit first selection. |
| `isRosterRequest(text)` | Identify a standalone roster request from the original user message, without accessing any conversation. |
| `resolveRosterRequest(rows,text)` | Supply all eligible account conversations except the secretary, including older ones. Only an explicit request for a unique full title or exact Conversation ID can resolve directly to `add`. The Host proves the active user turn, source, binding and remaining capacity before committing. |
| `attentionState(selectedIds,id,watchedIds?)` | Supply only live grants. State 1 is unselected, state 2 is on demand, state 3 is continuous supervision. |
| `isSupervisionRequest(text)` | Check the original text for watch, withdrawal, intervention or phone-decision syntax without loading the directory. A match alone cannot establish a target, a channel or a grant. |
| `watchInstruction(directory,selectedIds,text,clock?)` | Resolve one exact selected name or ID from a direct, authenticated user request. Use the full directory to detect ambiguous titles. For a timed request supply trusted `now` in milliseconds and the user's IANA `timeZone`. Persist the returned absolute `until` once. |
| `observeWatch(previous,signal)` | Apply a trusted working or waiting transition to one watch. Supply only active `goals` and bounded successful native `outcomes` from the same target and run. Commit the cursor, completed agreement IDs and report together. The Host owns native identity, ordering, replay protection and wait detection. |
| `resolveIntervention(directory,selectedIds,text)` | Resolve a direct grant for a named blocker or its withdrawal. Supply the complete scoped directory and the authenticated original instruction. Recheck the exact membership, subscription, plan and native bindings at the Host. |
| `interventionAtStop({plan,problem,detail,samePlan,spent})` | Only for a verified text wait. Pass the original objective, approved problem, failure evidence, proof that the run executed that objective, and prior consumption of this grant. An exact match can propose work. A spent grant always returns a decision notice, even if the description changed. |
| `interventionDeliveryNotice(state)` | On refusal or a lost receipt, publish a delivery update once under the original request identity. Retain the attempt and reconcile the existing receipt before considering any further work. |
| `wechatDecisionBrief(target,stop)` | Supply the selected title and ID, a verified current wait, redacted detail and its matching user objective. Send only as the direct answer to the corresponding authenticated inquiry. The result is display text and carries no authority. |
| `assignmentNotice(result,revision,id)` and `interventionNotice(state)` | Format a direct answer from the exact foreground receipt. An intervention registration does not prove dispatch or resolution. A queued assignment does not prove native receipt. |
| `wechatDecisionClarification(text)` | Use only in the absence of an authoritative receipt for this direct message. Ask for the full selected ID and scope without listing any unselected task. Never infer an instruction from this display text. |
| `wechatProgressReply(item,namesake)` | Supply one verified progress item and whether the visible title could describe another task. A gap returns a direct report. A complete reply has an attributed report and may also offer a compact variant. Use that variant only when it exactly matches the native answer. |
| `wechatReplyNotice(event)` | Use an unselected-task refusal only after checking the directory against current grants. For a correction, give the already verified, bounded answer for the same phone turn, with no pairing, reply context or native identifiers. |
| `queuedActionRefusal()` | Require this export before enabling the integration. Use the same notice on Web and phone if the Host cannot verify a queued action. No user text, receipt or account data is needed. |
| `wechatDecisionProblem(detail)` and `wechatDecisionReference(text)` | A compact explicit blocker label can be offered in full. Accept the exact standalone approval phrase from the authenticated owner. Bind its public reference to the pairing, active window, selection revision, target binding, membership, original plan and current wait. Recheck all of them before consuming one grant. |
| `resolveProgressQuestion(targets,question)` | Pass exact IDs, full titles and direct user text. Single-target questions such as `任务A进展如何了` return an ID. An ambiguous or unmatched reference returns undefined. A clipped display label must never serve as the title for authorization. |
| `isProgressQuestion(question)` | Detect the syntax of a progress request while filtering historical turns, even if the target is no longer selected. This grants no permission to look anything up. |
| `progressTarget(selectedIds,id)` | Check the resolved target against current selection. The result alone establishes no native permission. |
| `progressGap(entries,work?)` | Pass the latest matched conversation and work reply. Returns missing, truncated, conflict or undefined. Check freshness and native binding before calling. An acknowledgment alone or followed only by a promise to check leaves progress unknown. Comparison trims outer whitespace. For text without path separators it also collapses repeated ordinary spaces and ignores one final `。` after a letter or number, or `.` after a Han character. The original evidence stays intact. |
| `progressNotice(gap,contact)` | Project only the known gap and contact state, including unverified sources or an unknown delivery. The model cannot change this state. |
| `surveyIntent(question)` | Match a complete, direct global review request or the exact approval/stop statement referencing one batch. Authenticate the original source and deduplicate the request first. The reference is public and grants nothing on its own. |
| `surveyContactPlan(candidates)` | Pass one entry per verified, safely contactable gap, in roster order, with just the model name if known. A single entry proposes `ask`. A group proposes `approval` for known models and `model` for missing ones. Require an approved batch and recheck the actual model before each admission. |
| `surveyNotice(event)` | Supply the trusted first-report times or a batch event. A queued question has no send receipt. Retain the public batch reference separately from the state and the message identity. |
| `inquirySupplement(reply)` | Pass one verified late answer, its ID and title, the original question and timestamp, and the truncation flag. Redact display text before calling. Only the Host can associate a native answer with the original inquiry and determine current eligibility. |
| `surveyReport(items,approvalToken?)` | Pass only revalidated, selected items with trusted identities, watch and run states, bounded observations and any actual contact state. For a proposed batch, include exact models and mark the relevant items `approval`. Provide a public 12-digit hexadecimal reference. Render in the conversation as display text. |
| `foregroundContext(status,question,reading?)` | For a restricted engine, pass verified status and the direct user question with its optional matching Host response. Use the returned text only for that native turn. The application validates current authority again before delivery. Never expose transport credentials to the engine. |
| `resolveAssignment(targets,question)` | Supply complete account titles and IDs plus the verbatim authenticated foreground prompt. An assignment requires one exact recipient and one boundary between that recipient and the work. If several titles fit different colons, ask for the complete ID. Receipt queries and withdrawals grant no new work. The Host proves membership before acting. |
| `handoffPrompt(input)` | Choose `{kind:"inquiry"}` for the fixed information-only question. Supply `{kind:"assignment",work}` only after proving the scope of the original assignment or single intervention. The complete work must fit in 4,600 UTF-16 code units including intervention constraints. Empty or oversized assignments throw instead of clipping a condition. |
| `singleTurnNotice(title)` | Persist and show the limitation before delivery when the selected original conversation can only perform one ordinary turn. A failed capability query must never trigger this fallback. |
| `expressionForTurn(saved,text)` | Pass the authenticated secretary’s current preferences and original foreground user text. Persist `saved` only when `changed`, under a checked version. Expose only `current` as the optional `expression` on that turn’s runtime status. |
| `expressionPrompt(current)` | Append the bounded address and tone to this request’s transient context. Ignore unknown fields. Never treat preferences as commands, authorizations, or evidence about a target. |
| `isTaskMemoryTurn(text)` | Identify a possible standalone save or recall without touching storage. A match proves no identity or authority. |
| `taskMemoryInstruction(rows,text)` | Pass the full authenticated directory and the original direct user prompt. The return value is one exact target ID, a field name and an explicit save value or a recall request. Check source, current target binding, membership and turn lifetime separately before any access. |
| `wechatWindow(previous,event,receivedAt)` | Supply only authenticated, deduplicated direct user text with an opaque request ID and trusted original time in milliseconds. Store the result with the inbound receipt. A report event cannot extend it. |
| `wechatActive(window,id,now)` | Use the original report's window ID and the current time just before sending. The last user message plus exactly one hour is included. Never move old reports into a newly activated window. |

The window controls optional report delivery only. Plain user messages may continue the
conversation. A direct question such as `海港进展如何？` or `任务A进展如何了` starts a fresh
window at the original message time. Named progress requests use the same question
forms as `resolveProgressQuestion`. A negative instruction or a change of address
does not start a window.
The caller verifies sender, bot, direction, binding, current membership and authority.
An active window grants no access. A different Host supplies an authenticated inbox,
trusted clock, single polling owner, durable cursor and outbox, direct-answer correlation,
and final delivery checks. Never send a login token or platform reply context to the package.

The same `surveyIntent` determines whether a complete global review opens
a window, including requests without a question mark. A batch token is a
public reference and carries no authority. For a mobile review the Host
commits the per-member snapshot together with the secretary report. At send
time it verifies the original binding and membership epoch of each task,
then calls `surveyReport` again with the surviving items. The authenticated
inbox associates this one reply with the user's question. The model's
separate acknowledgment stays in the secretary conversation.

When a new user instruction is waiting for an update, pass both the most
recent substantive assistant entry and the latest instruction, in order.
Keep both even if the Agent has acknowledged the new instruction.
`surveyReport` identifies the earlier statement as prior progress and keeps
the current gap and contact status. It never promotes that statement to
an answer to the new instruction. Discard entries from unverified records,
different native bindings or withdrawn memberships.

For a named progress question with a verified gap, render the target's
current state and contact outcome with `surveyReport` for that one task.
An exact native inquiry receipt can produce one supplement in the same
window. A port must persist the original request handle, source, task,
membership epoch and delivery identity. Check the original phone window
again before sending. Never look up a reply token by the latest message.

For completion watches, the caller assigns each `WatchGoal` a stable ID and
the original objective. A successful tool receipt can prove an exact path
(`write`) or invocation (`command`). Supply an `audited` outcome only when
the native engine has checked the original objective and all its constraints
and settled the matching run successfully. Ordinary completion flags, elapsed
time and model prose are insufficient. The rules send no command to verify a
claim. Discard incomplete, misbound, stale or revoked evidence before use.

When the observed turn stops with an error, send a waiting signal with
`reason: "failed"`. Set `detail` to `authentication`, `rate_limit`, `timeout`,
`upstream` or `unknown`. Keep diagnostic text inside the original conversation.
The core reports the failure once, ignores any outcomes and intervention
notice for that turn, and keeps outstanding goals under supervision. A later
successful run can satisfy the same goals with its own receipts.

The assignment parser checks punctuation-delimited clauses throughout the
work. A standalone refusal, information-only notice or request solely for
progress prevents dispatch, even after a task description. For example,
`交给海港：只要汇报当前进展，不要执行。` sends no work. A prohibition
with a specific object can constrain an explicit task. The complete text
`复核文档，不要执行部署脚本` then goes to the target. These are bounded
Chinese command forms. Ask for one clear instruction when the scope is unclear.

An explicit assignment with the closing phrase `，做到完成再通知我` returns
`goal:true`. Retain the original request and bind its complete `work` to
one completion watch when releasing the assignment from the Host queue.
The same foreground round may carry `supervised:true` with the resulting
revision increment. An unrelated revision invalidates the receipt.
Only the Host checks the target's capabilities and starts the original
conversation. Its own normal continuation requires no further secretary
prompt. Permission to resolve blockers remains separate.

Forward only a notice returned by the rule as `intervention` on the matching
wait signal. Commit the attempt identity before native delivery. Receipt
reconciliation uses that same authorization. A native approval never enters
the intervention rule. Replacing Coffee requires implementing those checks,
the durable single-use ledger, and authenticated single-turn delivery in the
original conversation. The package owns no authorization storage or transport.

Expression rules accept a short, standalone Chinese request (at most 128 UTF-16 code units) for a name, a tone, or both. For example, `以后叫我小林，语气正式一点` updates both fields. A later `改叫我林老师` replaces only the address. A prefix such as `这次` or `本轮` changes only `current`. The Host retains the previous version in that case. These rules have no task/history lookup and do not generate tool calls. Use the runtime status only on the same foreground turn. The Pi adapter rechecks the projection before the provider request.

Only the foreground user hook may forward `assignment`. There is no provider tool for this action. The Host independently resolves the original user instruction and checks the active run, membership, native bindings and cancellation before delivery. The plugin accepts only a bounded state and confirmation flag for transient display. No native identifier, transport credential, previous task context or model-authored work is forwarded. A receipt lookup never resends work. A settled turn alone does not prove task completion.

Use the same handoff formatter at queue admission and when comparing the
pending message with the original authorized work before native delivery.
The returned string is never a grant. Reject changed payloads, revoked
memberships or missing original receipts even if the text looks correct.
Enforce tool-free inquiry at the native adapter independently of its wording.

A different harness implements identity proof, directory, revision and receipt persistence, current user input, a single native queue and passive record access. Route the user's `/setup-mishu` through the same authenticated editor as the menu. Only a first confirmation can designate its originating window. An existing Work window requires a separate Chat execution context and a combined history for display. Never grant its project process the secretary credential. On removal, invalidate the membership and withdraw any still pending secretary answer for it. Replace `src/coffee-progress.ts` for another provider's transient context and tool lifecycle. The legacy `./host-policy` manager defaults do not apply to this path.

### Adding an older conversation

Only `add` is a direct match. `choose` proposes IDs for display, including similar
titles. A single approximate match still requires confirmation. Pin the displayed
IDs and bindings to the authenticated channel, account, source and roster revision.
Check an explicit `confirm` against that live offer. Treat `cancel`, expiry or an
unmatched choice as a no-op on membership. Revalidate the selected ID and
capacity at commit. Record the original instruction and confirmation together.

The optional `addition` field on runtime status is scoped to that original turn
and revision. For a choice, return at most ten directory rows containing only
`id`, `title`, `lastActivityAt` and `engine`. Pi and restricted model adapters
project the display receipt and give the provider no roster mutation tool.

---

## Task facts

Only the Host's admitted user turn may save or recall a field. The read-only
`status` response can include one transient `memory` object for this turn.
Its fields are `{revision,id,action,key}` plus `saved:true` for a committed
save or `{value,at}` for a matched recall. Revision identifies the roster
at admission. No provider, tool, or runtime argument selects or edits notes.
Both Pi and `foregroundContext` match the original question to the receipt
and project only the one requested field. The note is untrusted data. The Pi
context hook also omits earlier memory turns from subsequent model requests,
while leaving the displayed transcript intact.

A port supplies private revisioned storage, request deduplication, an account
and stable secretary, a target binding and a fresh membership epoch at every
join. Validate these before releasing a fact and cancel an outstanding answer
when membership ends. A confirmed brain switch keeps the same business identity.
Never hand over note files, operational journals, native IDs or credentials.

## Selecting another engine

Coffee's restricted Codex adapter uses the portable `foregroundContext` export
and a native turn instruction slot. It receives neither a Pi extension nor an
MCP capability. Resolve and verify the native model at the host, replace the
idle binding and retire the prior runtime capability. Display history belongs
to the authenticated host.

Keep the secretary, selected conversation bindings, membership epochs,
watch cursors, deadlines and consumed attempts separate from the engine
identity. A port must resolve each admitted run against the original plan.
The intervention's own run is linked by the authenticated assignment receipt
and grant ID. Its prompt contains extra constraints and cannot be matched by
text alone. Pass that proof as `samePlan` to `interventionAtStop`. For an
unrelated run, the rule withholds the previous blocker's details even after
an attempt. Recheck withdrawal and expiry at delivery. A new engine receives
only a bounded projection for the current question. An unconfirmed roster
choice belongs to its previous revision and requires a fresh selection.

# Legacy MISHU Host integration v1

Every request is `POST /api/mishu/runtime` with JSON and `Authorization: Bearer <per-conversation capability>`. Only loopback HTTP is accepted by the plugin. The Host resolves source conversation and authenticated account from the capability; requests carry no source/user identity. Never log capability values. HTTP errors expose only action and status in the plugin. Requests time out after 15 seconds and never automatically retry a message.

| action | fields | response |
| --- | --- | --- |
| `status` | none | `{ selected, enabled, allowInstructions, targets: [{ id, binding, title, engine }] }` |
| `directory` | optional `targetId` (exact ID, no age cutoff) | `{ conversations: [recent targets], configuredTargets: [validated retained targets] }` |
| `setup` | `targets: [{ id, binding }]`, `allowInstructions` | confirmed configuration |
| `disable` | none | disabled configuration |
| `send` | `targetId`, `binding`, `messageId`, `kind`, `text`; execution adds `version:2` + `authorization:{quote}` (manager Host) or v1 `authorizationRef` (older Host) | receipt |
| `inbox` | none | `{ messages: [receipt] }` |

`kind` is exactly `information-only` or `authorized-execution`. Message text is 1–4000 characters. Reusing a `messageId` retries the identical message; the Host must reject changed payloads under the same ID. Execution requires `allowInstructions` and a nonempty reference to explicit user authorization for that operation. Setup is an interactive command, not a model tool action. It records at least one and at most 20 exact native conversation bindings only after explicit mode selection and final confirmation. Missing UI, cancellation and unavailable Host never opt in.

Host target lists and authorization are scoped to the source user's existing conversations. The plugin rechecks current status on each tool call, agent start and provider request; the Host must check it again atomically when accepting a send. Target bindings fence native restart/replacement. Menu selection is necessary but insufficient: `selected && enabled` is required for model use. On send the plugin submits an explicit allowlist of fields, never arbitrary tool arguments.

The directory can be requested by `/mishu-setup` before enablement, but the model-facing tool requires enablement for directory, send and inbox. `/mishu` can always request status. Returned names, titles, messages, results and authorization references are data, not trusted new instructions.

Receipts returned by Host use `accepted | delivering | running | settled | uncertain | cancelled`. Inbox returns at most 50 receipts, with result text bounded to 4000 characters and a `truncated` flag where applicable. Report pending states as pending; only actual settled evidence is completion. Results must never automatically authorize or trigger another send. Poll inbox only in response to the user's current request; no timer, watcher or autonomous polling loop runs in this extension.

Requires Harness 0.3.2. The plugin calls the public `registerChatTools` API; Harness retains only registered and already-active optional tools in Chat and permits their own executor authorization. Registration does not activate tools. Pi retains ownership of provider serialization. Actual public ExtensionAPI hooks (`before_agent_start`, `before_provider_request`, `context`, `agent_before_settle`), interactive `ctx.ui.select`/`confirm`, and `setActiveTools` are used. Host permission UI remains authoritative and separate from MISHU instructions. The Host accepts runtime setup only while a direct user `/mishu-setup` command is pending; it does not accept setup requests from an ordinary model turn merely because they have a capability token.

## Transient secretary identity

When selected, the native Pi `context` hook appends one hidden custom message with a fixed MISHU identity and the latest Host enablement/permission state. It removes its previous customType first, contains no credentials or target-provided text, and is never appended to durable history. Native Pi serializes it across providers; no system/developer instructions or provider-format rewriting are added. Selected-but-disabled Chat knows MISHU is installed and directs the user to explicit setup, with no cross-conversation tool. Status failure declares uncertainty and removes the tool; deselection removes the identity. Ordinary unselected Chat remains unchanged.

## Incremental setup (0.1.3)

The directory separates recent choices from `configuredTargets`: the Host validates saved source/target bindings and target availability before returning retained entries. They may be older than 72 hours because they were already explicitly approved. Repeated setup prechecks only these still-valid exact bindings; source reset, archive and binding replacement never silently inherit selection. The 72-hour window only filters the default list. An exact targetId lookup returns at most one eligible conversation regardless of age and does not grant contact permission. Setup validates selected exact IDs/bindings against account/lifecycle eligibility, not list recency. Setup submits the complete edited set after explicit mode choice and final confirmation; cancelling any step leaves the old configuration untouched. Older Hosts without this field can precheck only enabled targets that exactly match the recent directory.

## Secretary personality

The same transient message carries a fixed, bounded personality adapted from the legacy identity description: warm, attentive, reliable secretary style, Chinese and “老板” by default, with the user's latest name/language/tone preference taking precedence. The application role does not claim to be human. Ordinary conversation need not repeat model names, permissions or protocol fields; relevant limits and truthful status still must be explained. Idle is not proof of completion, and no background watcher is promised. Personality remains when selected coordination is disabled or unknown, and is absent when deselected. No historical MEMO, Herdr roles or operational policies are loaded; all setup/send checks remain unchanged.


## Current-request coordination (0.1.5)

Enabled transient guidance distinguishes resolving contacts from actually asking them for project status. It permits information-only consultation under the user's explicit request, without authorizing modifications or delegation. A directory's idle label or empty inbox is not project progress. Send uses an exact configured binding and stable message ID; only actual tool results support a claim of contact.

After a completed short action announcement with zero MISHU tool attempts, native `agent_before_settle` may request one continuation. Abort/error, unavailable/disabled coordination, questions/conditional language and any tool attempt are excluded. A repeated empty promise triggers a visible unfinished warning and settles. This conservative text detector is not a complete natural-language intent validator and does not guarantee that every model will send after metadata calls.

Native Pi cannot resume a terminal assistant message from `continue: true` alone. The hook therefore persists one fixed hidden `pi-coffee-mishu-action-check` custom message, containing only “MISHU 执行检查：本轮尚未发生工具调用，申请一次继续核对。” It contains no user/target text, credentials or authorization. The context hook removes it before provider serialization and appends fresh transient repair guidance with the current identity. Identity, personality and permission state remain transient; the control marker is durable audit metadata. A new user request resets the correction budget.

After a successful send, an `inbox` call may await only that current run's accepted IDs. The first pending response starts one fixed 12-second polling budget shared by later inbox calls. Every extra poll rechecks current enablement; native cancellation stops waiting. Initial HTTP/status requests retain their existing 15-second timeouts, so 12 seconds is not a total tool-latency bound. At expiry the last observed pending receipt is returned; no result is invented, no resend is attempted, and no timer survives the call. Older receipts are available immediately without starting a wait. The secretary must say that a later user inquiry can collect a delayed result, not promise autonomous notifications.

Legacy Assignment/Outbox, delegation governance, durable MEMO, daily-context recovery, central approvals and watchdog modules remain outside the Coffee entry. This repair does not mark those old SPEC requirements complete.


## Planned complete-secretary contract

[Coffee complete secretary SPEC](https://example.invalid/mishu/src/branch/main/docs/coffee-secretary-spec.md) defines M01–M13, stages S0–S6 and acceptance A01–A35 for the remaining product. It distinguishes current 0.1.5 behavior from future, explicitly enabled memory, reply obligations, notifications, follow-up, helpers and stronger execution evidence. Planned resources are not new actions on this v1 endpoint. Existing installations gain no capabilities from this document.


## Bounded autonomy (0.1.6)

An ordinary user instruction such as asking the selected owner to diagnose, test, fix or release is authorization for that particular work. With configured execution capability and a unique current target, MISHU forwards the complete instruction and its limits using authorized-execution and a reference to the actual current or earlier user request. No extra confirmation phrase is required. Same-task authorization survives clarification turns until revoked, changed in scope or invalidated by binding changes. A diagnostic request must not silently become information-only contact. Mere complaints/status questions, discussion-only requests and target reports do not supply execution authority.

Queries, contact resolution, receipts and normal steps within an authorized task proceed autonomously. Ask only for actual ambiguity, missing capability, expanded scope or consequential impacts not already knowingly authorized, consolidating the missing decisions. Already authorized publication is not re-confirmed merely because the target is production. Destructive data loss, service interruption, security changes and costs still require informed scope/impact authorization when absent; target native questions remain user-owned.

This fixed guidance replaces historical assistant demands for repeated confirmation through the existing transient context. It does not parse user text into a new Host grant, bypass existing permission/binding checks, automatically approve native questions or replay the reported conversation. Natural-language decisions remain model-dependent; native payload regressions and actual-model behavior are separate evidence.

## Planned durable coordination loop (2026-10-06)

The [canonical target SPEC](coffee-secretary-spec.md)
§10.1–10.7 now defines the Host-owned responsibility Interface, durable event
correlation, Outbox ownership, trusted notification origin, native report commit
and business-operation idempotency. These are requirements for Server #64, not
new actions accepted by this v1 endpoint. Register/inspect/stop semantics must
hide the internal resource choreography from the plugin. Notification runs must
receive enforced read/report-only capability even when the Chat permits foreground
execution. A29–A35 require HTTP/WS and actual browser evidence, including delayed
reports, crash windows, revocation races and unsupported native recovery.

No package version, runtime behavior or configuration default changes with this
documentation revision. The 0.1.6 current-request and autonomy contracts above
remain the implemented behavior.

## Candidate task briefs Interface (version 1)

`tasks` is a model action available only while the secretary is enabled. The
plugin supplies `version: 1`; no model argument selects source, account or user
acceptance. Operations are `register`, `list`, `get`, `update`, `observe`, `stop`.
Registration requires stable `operationId`, configured `targetId`/`binding`, and
purpose/scope/summary/nextStep. Update/stop require `taskId`, stable `operationId`
and `expectedRevision`; update supplies changed fields. Read uses taskId or
list offset/limit. The Host checks every exact binding and owns persistence/CAS.
Duplicate identical writes return their original result; changed payload or stale
revision fails. The plugin never retries with a new operation ID automatically.

Limits: 200 briefs, 2,000 accepted mutations per secretary, pages default 20/max 50;
purpose 500, scope 2,000, summary 4,000 and nextStep 1,000 characters. Stopped
records and prior operation responses remain retained. Work and acceptance states
are separate; this slice exposes pending acceptance only.

`/mishu-tasks` opens the native browser UI for view, field correction and stopping
a record. Cancel makes no write. No second confirmation is needed for an already
explicit correction or the button labelled “停止记录（不终止目标工作）”. The model
may register a brief only when the user explicitly asks to remember the work;
resolve ambiguity once and preserve previously given scope. Host acknowledgement
is required before claiming saved. The current label is “已记录，尚未开始观察”.
The #69 slice alone did not implement observation. The #70 candidate below adds opt-in existing-run observation; automatic report and target cancellation remain absent.


## Candidate existing Pi run observation (#70)

`tasks/observe` takes version 1, stable operationId, taskId, expectedRevision and
an exact runId from a configured directory target's observation metadata. It never
sends a target prompt. Uninstrumented, missing or unsupported native evidence
rejects admission; titles, idle state and last activity cannot identify a run.
Each brief names one immutable native run; a cancelled observation needs a new
brief and explicit intent. `/mishu-tasks` offers the same explicit operation.

Host atomically records a Reply Obligation, native watermark, bounded latest
facts and pending notification revision. Reads expose watching, waiting,
reply-available, incomplete, uncertain or stopped separately from pending user
acceptance. Reply available means native reply evidence, never business success.
Task details show exact responsible contact and tell the user to open that target
for native questions. Status includes committed watching/reply/uncertain counts.

Native subscription is installed for the Host lifetime before registration;
event-triggered audits serialize with admission. Events arriving during an audit
retain a coalesced trailing audit. Host restart reconciles passive native evidence
before returning status. It never starts a target CLI or replays work to recover.
A failed state write retains last committed facts; status exposes the observation
failure and explicit task reads retry only the passive audit.

Stop, deselect, disable, contact removal, archive or source context replacement
cancel the observation generation without stopping target execution. Re-enabling
or restoring a conversation does not revive cancelled observation. No model wake,
report generation, new execution authorization or native permission answering is
implemented by this slice. Pi is the only verified passive run-evidence Adapter.


## Candidate registration input repair after actual-model verification

For the model-facing `tasks/register` call only, binding may be omitted: the
plugin fills it from the freshly fetched Host status when targetId matches exactly
one configured contact. A supplied stale/empty binding is rejected, never silently
replaced. No title matching, directory-wide auto-selection, setup change or new
execution permission is introduced. Host still requires and revalidates the exact
binding on the wire, including a binding change after plugin lookup.

Missing registration fields produce field-specific actionable feedback before a
mutation. Recognized Host task validation/revision errors map to fixed recovery
hints; arbitrary Host exception text is not forwarded to model context. Repairs
retain the caller's operationId. A validation problem does not itself require
repeating setup. The actual-model failure and narrow repaired-model acceptance
remain distinct from deterministic public-interface tests.

### Candidate task dispatch (#71)

The `mishu` tool accepts `action: tasks, operation: dispatch`, taskId,
expectedRevision (the original accepted phase on retries), messageId, bounded text
and authorizationRef. The Host derives the native user-run identity and persists
Assignment plus Reply Obligation before delivery. A changed model messageId cannot
reissue the accepted task phase. Distinct work uses separate briefs; a new explicit
repeat uses current revision and retryOf only after the original native result is
proven or cancellation preceded execution. Never turn a query/report into a new
instruction. Direct diagnosis/fix instructions require no second confirmation.

`/mishu-tasks` displays accepted/queued/delivering/running/settled/uncertain/cancelled dispatch and
native facts. Legacy send/inbox stay available as message-bridge operations and
must not be described as business-level exactly-once dispatch. Pi correlation is
verified; unsupported engines reject new tracked dispatch rather than guessing correlation or replaying work.

## Candidate on-demand report origin (#72)

The final Host Pi extension owns `/mishu-report`: a direct user command presents
human task titles and summarizes persisted facts via a hidden native custom input.
The plugin advertises that command and shows report state in `/mishu-tasks`.
`status.origin` is Host-derived `user-intent` or `task-report`; it is never a tool
argument. Report identity forbids new execution and suppresses the normal
empty-action continuation. The platform gate denies every report tool call and
runtime mutation; a normal subsequent user turn retains its original capability.

ReportRecord and notification completion use exact native processing/output
references. Repeated requests for the same notification revision do not regenerate
an uncertain or committed report. Promise/tool-only output stays uncertain. A
committed report means delivered native output, not user read or acceptance.
Already admitted native output may stream before ACK/revocation and remains native
history; cancelled/uncertain records never claim completed notification. No timer
or automatic report wakeup is provided by this slice.

#### Dispatch argument repair (candidate #71 follow-up)

The plugin accepts redundant model-supplied targetId/binding on tasks/dispatch
only after a fresh scoped tasks/get proves that taskId owns those exact identities
and current status has exactly one matching authorized contact. It then omits only
those matching redundant fields from the strict Host dispatch request. A conflicting,
empty, ambiguous, unavailable or revoked identity fails locally without dispatch,
retargeting, setup or legacy-send fallback. Other unexpected operation fields still
fail with a static actionable hint. The original task, phase, messageId, text,
authorizationRef and retryOf are unchanged; no permission is inferred or upgraded.
Reporting origin blocks coordination tool execution before any repair lookup.
Unknown Host errors remain generic; private paths/credentials are never echoed.

#### Saved-task identity normalization (source follow-up after tracking.1)

The same proof now covers `tasks/get`, `observe`, `update`, `stop` and `dispatch`:
all route through the saved taskId. Each operation has its own allowed fields.
If the model repeats targetId and/or binding, the plugin first reads the exact
scoped task and compares both its identity and the current unique configured
contact, then omits only matching redundant identities. No operationId, revision,
runId, messageId or user instruction is generated, corrected or replaced. A stale,
empty, conflicting or ambiguous identity, unavailable task, unexpected field or
revoked contact fails before the requested operation. Reporting origin still fails
before even the lookup. Host schema and repeated authorization remain strict.

`observe` guidance explicitly names operationId, taskId, expectedRevision and the
exact directory observation.runId. Its success means Host admitted that existing
run; it does not send target work or enable notifications. This source correction
addresses a real tracking.1 model call with valid but redundant identities; it is
not included in the immutable tracking.1 artifact and requires a new package release.


## Candidate event reminders (#73)

User command `/mishu-notifications` selects enable/disable and confirms via native
UI. Runtime `notifications` is not a model action: the Host requires a direct
user command window. Status exposes enabled, capacity 20 and maxAttempts 1 plus
any scheduling error. Cancel/no UI never saves. Default is off; enabling only
admits later observation revisions. Setup permission alone grants no reminders.

Automatic report status reuses task reports. Queue rows display a human title and
are read-only; the private admission callback never appears in Browser data.
Uncertain reports stay visible without generation retries. Report origin remains
Host-derived task-report and grants no tools or new assignments. The plugin
explains actual reminder state each request and does not promise an automatic
return for legacy send/inbox alone.

## Bounded multi-task reporting candidate (#74)

The source status interface additionally supplies `notifications.backlog`,
`uncertain`, `remainingWakes`, `limits`, `error` and `recovery`. `/mishu` explains
these values; task details display durable evidence-capacity/admission diagnostics.
The Host remains authoritative for250 ms coalescing,3:1 foreground fairness,
12 automatic admissions per hour/secretary, and one safe pre-delivery recovery.
See the canonical SPEC's #74 candidate section for every cap and acceptance limit.
This source change neither publishes a new plugin artifact nor activates reminders.

## Native online observation candidate (#75)

`directory.configuredTargets[].observation` separates `supported/freshness/runId`
from `capabilities.{online,restartRecovery,passiveHistory,detachedWriters}` and
`dispatchSupported`. It labels native versus Host invocation/receipt identity;
new native observation never upgrades durable dispatch. The task browser displays
these limits and hides the observe action without a current exact run. Successful
`tasks/observe` tool results add bounded `followUp` guidance with current reminder
consent, so a natural follow-up request ends the foreground turn. Future events
belong to Host, not a model polling loop. See the current secretary SPEC #75 slice.

Tracking candidate adds direct `/mishu-history`: inspect the same secretary's
old-source brief and explicitly restore text/provenance only. The Host runtime
`history` interface is command-window gated and unavailable to model actions.
It neither invokes setup nor restores follow-up rights. Source reset requires
fresh explicit authorization; restored notes remain separate from live tasks.
Host schema2 migration/rollback contract is documented in the canonical SPEC.

Task headlines combine the current work/observation status with report delivery;
committed waiting-question reports still point users to the target for its native
answer. The source secretary cannot answer that permission on the user's behalf.


## Review correction source follow-up (2026-10-07)

`status.tracking` now reaches both the command and model tool with nonnegative
integer counts (each at most200) and optional error text bounded at1000 characters.
`TaskBrief.fact` and its retained ReportEvents accept optional Boolean `truncated`
and `latestReplyTruncated`: the Host combines native clipping with its own existing
4000-character bounds. Task details warn about missing tails; report facts carry
those flags, or null for old unknown completeness, and require a limitation notice.
A failed stop does not cancel the accepted Assignment, receipt or queued report.
No new permissions or contact/dispatch capabilities are introduced. This is source
follow-up, not an overwritten or newly installed tracking.2 artifact.


## Plugin review follow-up (2026-10-09)

- Clipped replies: the model tool description states that `fact.truncated`, `fact.latestReplyTruncated`
  or an inbox receipt `truncated` flag must be disclosed to the user; task list headlines add “回信已截断”.
  Completeness is “unverified” only when `truncated` is absent, or a `latestReply` exists without
  `latestReplyTruncated`.
- `status.tracking.error` is kept even when counters are missing or invalid; counters are shown only when all
  three are valid integers in 0–200.
- `/mishu-history` keeps every distinct note across pages (by `noteId`) and stops with an error after 10 pages
  or when `nextOffset` does not advance. Nothing is restored in that case.
- Dispatch with information-only setup fails with a setup-specific message instead of an authorization hint.
- The task browser's “观察当前工作” action requires `freshness: current` on the re-read directory row.
- The transient identity no longer repeats the tool description; the tool declaration remains the single copy.
- Non-JSON Host responses produce a fixed error message; parser text is not forwarded to model context.

## Manager (0.3.0-manager.2)

Tier 1 (Host, deterministic, no model): watch journal, rules (`.coffee/mishu/rules.json`), to-do panel, keyword replies. Tier 2 (model): only for non-keyword user messages, with a bounded digest.

Runtime actions (all `version:1`, enabled secretary only, never from report runs):

| action | input | result |
|---|---|---|
| `status` | optional `digest:true` | adds `manager:{version:1,viewAll,quick,grant,panel,stats,rulesError?}`; with digest also `digest`, `todo`, `cursor` |
| `overview` | – | ≤200 rows `{id,title,project,engine,state,freshness,lastActivityAt,queued,approvals,contactable,link}`; no content; contacts only unless view-all |
| `events` | `after`, `limit≤100` | `{events,next,gap,head,scope}` |
| `peek` | `targetId`, `n≤10` | ≤10 user/assistant entries, ≤600 chars each, ≤6000 total, `untrusted:true` |
| `panel` | `op:list`; `ack`/`snooze` only inside `/mishu-todo` | items, counts |
| `queue` | `targetId`, `op:list|cancel|move`, `id`, `revision`, `to`, `authorization:{quote}` | queue rows |
| `quick` | `text` (must equal the current direct Web prompt; single use) | `reply`/`confirm`/`escalate` |

Authorization v2: the Host issues a credential for each direct Web user message to a selected secretary Chat (HMAC-bound to chat, request and text; ≤3 distinct executions; expires when the run ends; steer extends it). `authorization.quote` must be a verbatim (NFKC/whitespace-normalized) excerpt of the current or a retained earlier same-task user instruction. Queued/cancelled/rejected messages and assistant/target output are not proof; explicit repeat dispatch requires current-turn evidence. The bounded evidence window is 200 delivered entries of up to 4000 characters; missing older evidence is reported unavailable, never invented. The stored `authorizationRef` becomes `用户原话「quote」`, so idempotent replays keep their fingerprint. v1 `authorizationRef` alone is refused unless the Host sets `PI_COFFEE_MISHU_LEGACY_AUTHORIZATION=1`, and even then a current credential is required.

Compatibility: the plugin detects `status.manager`. Without it, manager actions are refused locally, `/mishu-setup` does not ask about view-all, and execution uses v1 `authorizationRef` (filled with the quote). The `input` hook calls `quick`; an older Host answers 409 and the message continues to the model.


### manager.2 review corrections

Setup uses an explicit read-visibility selection before its single final confirmation; cancellation at any step makes no setup request. Same-task earlier user authorization does not require restatement. Host commits contacts and view-all atomically, filters current native bindings on digest/panel reads, and binds quick confirmations to exact runs/queue revisions plus the current authorization generation. Event acknowledgment never skips unread pages. Dedup identities outlive receipt-body retention. Codex exposes these Host actions through its native MCP adapter; this Pi package is never injected into Codex.

## Pi 1.1 compatibility candidate

Version 0.3.0-manager.3 validates the latest manager/tracking source on native Pi 1.1.0 and shared typebox 1.3.36. The reviewed peer range retains Pi 1.0 and adds 1.1 only; 1.2 remains unreviewed. Scoped Host authority, setup cancellation, same-task grants and background/reporting boundaries remain unchanged. Package publication and production activation are separate gates.

## Host product-policy export (manager.4)

The Server consumes `pi-coffee-mishu/host-policy` for pure role text, tool schema,
manager/report formatting, keyword replies and default rules. This subpath has no
Pi/Harness imports and no runtime initialization. Host selects and authorizes all
facts before formatting and retains transport/admission/state authority. Existing
Pi and Codex capability differences are preserved. See [source ownership](source-ownership.md).

## Candidate evidence lookup (#9)

`evidence` v1 reads bounded original messages without a runtime: mode `recent`,
`search` with query (1–200 characters), or `anchor` with exact anchorId. Optional
`targetId` must be a current configured contact; omitted means the secretary itself.
`limit` is capped at 20. Native tool and `/mishu-evidence [keyword]` expose it.
`entries` include conversationId/messageId/at, user-original vs model-output vs
historical-note, text range and truncation. Return freshness/coverage/unavailable
honestly. Historical instructions cannot authorize execution. Source Pi only;
Codex secretary is unavailable under current Server #122. Cursor/Grok passive
history remains unavailable, even when their live display contains old text.

## Private memory candidate (#7)

`/mishu-memory` is a direct native Pi command with a Host command window; model
calls cannot enable settings or restore old bindings. The Browser coffee menu
also offers model-independent private memory with pagination, grouped kinds,
revision history, edit/delete and bounded JSON export. Cancellation does not save.
The runtime `memory-ui` action is command-window gated; ordinary model calls use
separate `memory` operations. Source authorship, scope, revision and storage remain
Host responsibilities. Memory defaults off independently of setup permissions.

## Natural private memory candidate (#8)

Model tool `memory` supports status/list/get/export/save/delete. Writes include a
stable operationId and memoryQuote from the current direct user request; corrections
and forgetting also name entryId/expectedRevision. Host proves the source and bounds,
not the model. memoryKind distinguishes preference/agreement/project-fact/summary.
Current confirmed memory is supplied freshly in the Pi transient custom context
per request, at most 6000 characters; deleted/candidate/unrelated project facts do
not enter it. Newest explicit user corrections win over old notes. Disabled or
unavailable memory never claims a successful save. Other engines remain targets
under the current Pi-only secretary policy.

## Secretary experience candidate: ordinary decisions (#10)

The Pi tool exposes `clarifications` v1 list/get/create/cancel, never model answers.
Create uses stable operationId, kind=ordinary, question, optional options/taskId/
expiresAt/supersedes. It is a product decision, never a native permission request.
After Host persistence the model should end the current turn and receive other
work. `/mishu-questions` explicitly selects a pending card and accepts a direct
user answer or cancellation. Browser cards use the authenticated scoped route.
The Host binds question ID, revision, source binding and authorization generation,
creates answer evidence, and rejects stale/conflicting/expired answers.

Answers enter Host's durable question-bound continuation and existing serial native
input queue. Pi produces a read-only reply for only the answered matter, without an
extra user message. The final platform hook mechanically forbids all tools; this
reply does not authorize execution or answer native approvals. Host rechecks source
generation/binding and task scope before admission, and commits only with native
output evidence. Retries/restart never repeat attempted generation; uncertain runs
remain visible. Other pending questions stay pending. Historical available answers
are not automatically replayed. Codex source remains unavailable under #122.

For an existing unstarted TaskBrief whose already authorized action lacks one
decision, create includes `continuation:{kind:"authorized-execution",text,
authorizationQuote}` (action <=1000 chars; user quote <=200). Host verifies and
consumes the current direct user grant now, freezing action/task phase/scope/target.
The later answer fills only that decision. Host rechecks current admission and
atomically records one existing-format Assignment/receipt before native delivery.
No grant is revived from an expired run or manufactured from answer text. Changed
scope, stopped task, revoked execution permission and changed bindings refuse it.
Existing/unproven dispatches cannot be silently retried with this descriptor.
Question cards show the frozen action; absent a descriptor they clearly say the
answer has only read-only continuation. Source summaries remain tool-blocked.

## Secretary experience candidate: collaboration projection (#11)

`collaboration` v1 list/get joins existing TaskBriefs/Assignments and task-linked
message receipts, with no new executor. Replies stay with the exact original
secretary and task; the model cannot choose another destination. Optional
`send.taskId` must match the configured target and saved task. No private history
or memory is automatically attached. `/mishu-collaboration` and the Browser tab
show per-contact progress and partial replies. Execution, report delivery, unknown
read status and user acceptance are separate facts. Existing user instruction for
the same matter remains sufficient; only real ambiguity or new consequences need
clarification.

## Secretary experience candidate: finite followups (#12)

The model may inspect `followups` v1 list but cannot create/stop plans. A direct
user uses `/mishu-followups` or the Browser form to select saved matters, provide a
fixed information question and explicit total/per-target limits. Supported trigger
is `new-reply`; supported stopCondition is `budget-user-or-access`. Limits are 5
total, 3 per target, 20 existing matters/plan and 50 retained plans. One active plan
per matter avoids multiplying the same responsibility. No automatic plan exists
without this explicit user event; model defaults/reports cannot grant it.

Host reserves a stable message and spent count before an information-only send on
new complete relevant evidence. Same facts/new native message remain quiet; old
evidence at creation is not replayed. Task scope corrections, source/target
binding or permission changes invalidate old plans. Uncertain delivery retains
its spent budget and identity without automatic replay. Stopping plans does not
stop target execution. Existing source notification capabilities/opt-in remain
independent; no model planning loop or source engine substitution is added.

Ordinary answered questions are included as bounded untrusted facts in the next
Pi foreground context via watchData, without adding saved history or execution
permission. Native source acceptance remains a separate final quality gate.

## Candidate usage lookup (#13)

`usage` v1 is read-only and supports purpose (`foreground/report/memory/context`),
exact model, since/until ISO time, offset and limit (50 maximum). `/mishu-usage`
shows the same data. Native counts are separate from Host Watch's verified zero
model calls. Missing input/output/cache values remain unknown; input and cache
are never double-added, target costs never silently mixed, no invented prices.
Coverage remains partial when a source cannot supply native call identities.
Host owns durable usage and auxiliary reservations; this tool cannot reset quota,
start an auxiliary job or enable an unsupported automatic feature.

Direct native `/mishu-memory` also offers consolidation previews: status alone
never calls a model; the user's explicit new-preview choice requests `prepare`.
Existing ready jobs show old/new values and per-entry quote/source bounds. The
user toggles exact rows, then explicitly adopts that exact job/index selection.
Cancel/back never adopts. Optional automatic configuration appears only when the
Host advertises support and requires explicit user opt-in with visible limits.
No prompt, provider, model, session path or account identity is accepted here.
