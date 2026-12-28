# MISHU source and issue ownership

The independent `awangs/pi-coffee-mishu` repository owns MISHU product specifications,
feature issues, personality, coordination guidance, tool declarations, reply formatting,
keyword classification and default notification policy. Pi extension entry remains
`src/coffee.ts`. Legacy Herdr source is historical and is not loaded by Coffee.

## Pure Host policy export

`pi-coffee-mishu/host-policy` is a dependency-free ESM export, implemented in
`src/host-policy.mjs` with `src/host-policy.d.mts` declarations. It must load in plain
Node without initializing Pi, Harness, a provider, credentials, a timer or storage.
The MJS is maintained source, not a generated duplicate of Server code.

| Export | Responsibility |
| --- | --- |
| `secretaryInstructions` | Retained historical native guidance export; current Server #122 only admits Pi Chat secretary sources |
| `mishuToolDefinition` | Historical MCP declaration compatibility; does not authorize a Codex secretary source |
| `managerInstructions` | Format Host-selected observation summaries as untrusted product context |
| `formatReportFacts` | Format already-authorized factual DTOs and report instructions; never selects or reads a task |
| `classifyQuick`, `quickReply`, `templateValue` | Pure keyword interpretation and bounded presentation |
| watch constants/types, `DEFAULT_RULES`, `DEFAULT_WATCH_CONFIG` | Declarative product defaults, no subscriptions or execution |

Server imports this versioned package subpath. Compatibility re-exports may remain
at old Server paths; product changes belong here. Pi and Codex entry descriptions
can differ where their verified capabilities differ; this move does not add automatic
Codex reports or unify native schemas by dropping their constraints.

## Server still owns Host

`pi-coffee-server` retains account scope, native bindings and capabilities, grants,
foreground admission, MCP transport, tool request validation, one-time confirmations,
queues, journals, watches, receipts, report admission and output proof/recovery.
Browser controls and authenticated HTTP/WS also remain Server responsibilities.
A package formatter cannot grant permission or mint trusted evidence. Host rechecks
actual authority independently of the model-visible tool schema and prompt.

## Verification and releases

This split is source-only: product strings/defaults and public behavior are preserved.
Use an immutable new package (`0.3.0-manager.4`) and pin its exact artifact in Server;
never replace manager.3 in place. Verify the packed subpath in plain Node, the native
Pi loader, Server public HTTP/WS and native MCP discovery. Normal package and Server
checks plus fresh-clone verification still apply. Publication does not activate services.

The [secretary experience specification](secretary-experience.md) and
[DeepSeek-Bot research](research/deepseek-bot-mishu-20261011.md) are canonical here.
Server retains reference pages, not another editable copy. Feature tickets belong
in this repository; any Server-only implementation ticket links back to the MISHU
feature. Do not move the Host runtime to this repository merely because a file has
`mishu` in its name.

Candidate secretary-experience presentation uses the same pure export:
`formatFollowupContact` formats only Host-authorized purpose/question fields;
`collaborationPresentation` and `COLLABORATION_STATE_LABELS` own product labels and
remaining-responsibility wording. Host retains exact task routing, state projection,
authorization, durable contact counts and native delivery. Browser consumes the
Host-provided stateLabel rather than maintaining another product status dictionary.

The 0.4.0 experience candidate also exports pure memory intent/extraction policy and
clarification-answer formatting. Host validates current user sources, native bindings,
resource limits, permissions and durable reservations. A formatter never grants
execution authority. These policies remain in this independent package.

## Portable V2 policy

The opt-in V2 path imports the independently packed `pi-coffee-mishu/core`.
The Pi extension uses the same TypeScript sources.
A replacement adapter must provide these inputs and
checks before using the [portable rules](integration.md#portable-core).

| Product decision in this package | Host responsibility in Coffee or another harness |
| --- | --- |
| Select watch or intervention syntax with `isSupervisionRequest` and resolve the instruction with the same parsers | The active secretary UI supplies its local time zone. The Host proves the original user turn, scope, target and current grant. Browser controls and platform commands stay with the UI. |
| Render an information-only inquiry or the complete permitted assignment with `handoffPrompt` | Authenticate the request, reserve a receipt, compare the exact pending message, enforce tool restrictions and deliver at most once. A prompt has no authority. |
| Suggest a single inquiry or group approval with `surveyContactPlan` and format review updates with `surveyNotice` | Verify gaps and model availability. Enforce approval, maximum concurrent starts and stopping conditions. Record each notice under its own event identity. |
| Format a late reply with `inquirySupplement` | Verify the original request, native evidence, membership epoch and cancellation. Redact and bound facts before formatting. |
| Format a phone reply, refusal or correction with `wechatProgressReply` and `wechatReplyNotice` | Verify the pairing and time window, compare the native answer and commit the correlated outbox entry. Only the adapter handles private reply tokens. |
| Format a Web or phone refusal with `queuedActionRefusal` | Check the original action, target and applicable receipt again. The Host decides whether to refuse and routes the notice to the original channel. |

The portable core does not read credentials, start Agents or store report receipts.
Coffee checks all required exports before enabling V2. A matching version
number alone cannot establish compatibility.
