import { randomUUID } from "node:crypto";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { currentHarnessMode } from "pi-coffee-harness";
import { Type } from "typebox";
import { MISHU_HOST_API_VERSION as schemaVersion, isProgressQuestion, resolveAssignment, resolveProgressQuestion, type TargetIdentity } from "./core.ts";
import { StringEnum } from "./enum-schema.ts";
import { expressionPrompt } from "./expression.ts";
import { isTaskMemoryTurn, taskMemoryPrompt } from "./task-memory.ts";
import { isRosterRequest, rosterPrompt } from "./roster-add.ts";
import { assignmentNotice, dispatchClarification, isTarget, noReading, object, projectFacts, readingPrompt } from "./progress-context.ts";

type Response = Record<string, unknown>;
type Request = (action: "status" | "progress" | "assignment", body: Response, signal?: AbortSignal) => Promise<Response>;
interface Roster { revision: number; targets: TargetIdentity[]; expression?: string; watch?: string; survey?: string; memory?: string; addition?: string; intervention?:unknown }
interface Reading { revision: number; id: string; facts: string; readingId: string }
const identity = "pi-coffee-mishu-progress";

export function registerProgress(pi: ExtensionAPI, request: Request, activate: (enabled: boolean) => void) {
  let reading: Reading | undefined;
  let assignment: { revision: number; id: string; message: string } | undefined;
  let inContext = false;
  let projectedExpression: string | undefined;
  let question = "";
  let projectedMemory: string | undefined;
  let projectedAddition: string | undefined;
  // Keep a reference to the latest verified turn for a conversational
  // follow-up, never a transcript or an authorization across a restart.
  let priorReading: { revision: number; id: string; timestamp: number; question: string } | undefined;
  let ordinarySince: number | undefined;
  let projectedReading = false;

  async function roster(signal?: AbortSignal): Promise<Roster | undefined> {
    if (currentHarnessMode(pi) !== "chat") return;
    try {
      const data = await request("status", { schemaVersion }, signal);
      if (data.schemaVersion !== schemaVersion || data.selected !== true || data.enabled !== true
        || (data.origin !== undefined && data.origin !== "user-intent")
        || typeof data.revision !== "number" || !Number.isSafeInteger(data.revision)
        || !Array.isArray(data.targets) || data.targets.length > 10 || !data.targets.every(isTarget)) return;
      return { revision: data.revision, targets: data.targets,
        addition: rosterPrompt(data.targets, question, data.revision, data.addition),
        intervention: data.intervention,
        memory: taskMemoryPrompt(data.targets, question, data.revision, data.memory),
        survey: data.survey === "posted" || data.survey === "empty" ? data.survey : undefined,
        watch: data.watch === "watch" || data.watch === "stop" ? data.watch : undefined,
        expression: object(data.expression) ? expressionPrompt(data.expression) : undefined };
    } catch { return; }
  }

  function reset() {
    reading = undefined;
    assignment = undefined;
    inContext = false;
    projectedExpression = undefined;
    projectedMemory = undefined;
    projectedAddition = undefined;
    projectedReading = false;
    question = "";
    activate(false);
  }

  function priorAvailable(current: Roster | undefined) {
    const prior = priorReading;
    return prior && current?.revision === prior.revision && current.targets.some(t => t.id === prior.id);
  }

  function check(current: Roster | undefined) {
    if (!priorAvailable(current)) priorReading = undefined;
    if (assignment && (current?.revision !== assignment.revision || !current.targets.some(t => t.id === assignment!.id))) {
      reset();
    }
    if (reading && (current?.revision !== reading.revision || !current.targets.some(t => t.id === reading!.id))) {
      reset();
    }
    return reading;
  }

  pi.on("before_agent_start", async event => {
    reset();
    if (event.messageType !== "user") return;
    question = event.prompt;
    // A new lookup ends the previous thread even when this name cannot
    // resolve, the Host refuses it, or its response never arrives.
    if (isProgressQuestion(question)) priorReading = undefined;
    const current = await roster();
    if (!current || current.survey || current.intervention || current.memory || isRosterRequest(question)) return;
    const instruction = resolveAssignment(current.targets, event.prompt);
    if (instruction) {
      // There is no model-callable send action. Only forward the exact prompt
      // and project the Host receipt, never its storage or native identifiers.
      const result = await request("assignment", { schemaVersion, question: event.prompt }).catch(() => undefined);
      // The Host can commit exactly one completion watch for this direct
      // instruction. Every other revision change still cancels the receipt.
      const revision = instruction.action === "dispatch" && instruction.goal && result?.supervised === true
        && result.id === instruction.id && result.revision === current.revision + 1
        ? current.revision + 1 : current.revision;
      const message = assignmentNotice(result, revision, instruction.id);
      assignment = { id: instruction.id, revision, message };
      return;
    }
    const id = resolveProgressQuestion(current.targets, event.prompt);
    if (!id) return;
    try {
      // Host verifies the original foreground message, scope, binding and replay
      // identity. Only this hook can request a read, never a provider/tool retry.
      const result = await request("progress", { schemaVersion, question: event.prompt });
      const facts = projectFacts(result, current.revision, id);
      if (!facts) return;
      reading = { id, revision: current.revision, facts, readingId: randomUUID() };
      activate(true);
    } catch { /* No retry on timeout, transport failure or refusal. */ }
  });
  pi.on("agent_end", reset);

  pi.on("context", async event => {
    const current = await roster();
    const active = check(current);
    inContext = !!active || !!assignment;
    projectedExpression = current?.expression;
    projectedAddition = current?.addition;
    projectedMemory = projectedAddition ? undefined : current?.memory;
    // Keep the visible transcript intact. Do not let an earlier "remember"
    // turn or an assistant's reply bypass this turn's access check.
    let lastUser = event.messages.length - 1;
    while (lastUser >= 0 && event.messages[lastUser].role !== "user") lastUser--;
    const user = event.messages[lastUser];
    if (active && user?.role === "user") priorReading = {
      id: active.id, revision: active.revision, timestamp: user.timestamp, question,
    };
    if (priorReading) ordinarySince = undefined;
    else if (user?.role === "user") ordinarySince ??= user.timestamp;
    projectedReading = false;
    let privateTurn = false;
    let staleLookup = false;
    const messages = event.messages.filter((m, index) => {
      if (m.role === "user") {
        const text = typeof m.content === "string" ? m.content :
          m.content.map(block => block.type === "text" ? block.text : "").join("");
        if (index < lastUser && isProgressQuestion(text)) {
          staleLookup = !priorReading || priorReading.timestamp !== m.timestamp || priorReading.question !== text;
          if (!staleLookup) projectedReading = true;
          privateTurn = staleLookup;
        } else {
          // An ordinary follow-up can repeat a fact in different words.
          // Hide that exchange too, while retaining later independent chat.
          privateTurn = index < lastUser && (isTaskMemoryTurn(text) || isRosterRequest(text) ||
            staleLookup && (ordinarySince === undefined || m.timestamp < ordinarySince));
        }
      }
      return !privateTurn && (m.role !== "custom" || m.customType !== identity);
    }).map(message => {
      if (message.role !== "toolResult" || message.toolName !== "mishu") return message;
      // Providers may reuse a call ID across turns. Project only facts from
      // this verified reading, never content copied from a historical result.
      const text = active && object(message.details) && message.details.readingId === active.readingId
        ? active.facts : noReading;
      return { ...message, content: [{ type: "text" as const, text }], details: {} };
    });
    if (!current) return { messages };
    const content = readingPrompt(current.expression, active?.facts, assignment?.message, current.watch, current.survey, current.intervention) +
      (projectedAddition ? "\n" + projectedAddition : projectedMemory ? "\n" + projectedMemory :
        active || assignment ? "" : dispatchClarification(question));
    return { messages: [...messages, { role: "custom" as const, customType: identity, content, display: false, timestamp: Date.now() }] };
  });

  pi.on("before_provider_request", async (_event, ctx) => {
    // A revocation after context assembly must also stop the in-flight payload.
    if (!inContext && !projectedExpression && !projectedMemory && !projectedAddition && !projectedReading) return;
    const current = await roster();
    if (projectedReading && !priorAvailable(current)) {
      priorReading = undefined;
      return ctx.abort();
    }
    if ((projectedAddition && projectedAddition !== current?.addition) || (projectedMemory && projectedMemory !== current?.memory) ||
        (projectedExpression && projectedExpression !== current?.expression) || (inContext && !check(current) && !assignment)) ctx.abort();
  });

  pi.registerTool({
    name: "mishu",
    label: "MISHU",
    description: "只读查看用户本轮点名查询的工作记录。不能向目标发消息、派工或修改名单。",
    parameters: Type.Object({ action: StringEnum(["progress"]) }, { additionalProperties: false }),
    defaultActive: false,
    async execute(_callId, args, signal) {
      const active = check(await roster(signal));
      const details: { readingId?: string } = {};
      if (!active || args.action !== "progress" || Object.keys(args).length !== 1) {
        return { content: [{ type: "text", text: noReading }], details, isError: true };
      }
      details.readingId = active.readingId;
      return { content: [{ type: "text", text: active.facts }], details };
    },
  });
}
