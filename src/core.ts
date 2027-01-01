export {transcript, activityTimeline, receiptHandoff, changeKind, canKeepFinished} from "./orca-projection.ts";
// Portable rules. The host supplies the authenticated directory and current roster.
export { handoffPrompt, inquirySupplement } from "./handoff.ts";
import { progressLabelGroups, progressLabels } from "./inquiry.ts";
export { progressGap, progressNotice } from "./inquiry.ts";
import { assignmentScope, dispatchTarget, withholdsExecution } from "./assignment-goal.ts";
export { singleTurnNotice } from "./assignment-goal.ts";
export { isRosterRequest, resolveRosterRequest } from "./roster-add.ts";
import { rosterPrompt } from "./roster-add.ts";
export { surveyIntent, surveyReport, surveyContactPlan, surveyNotice, wechatProgressReply, type SurveyItem, type SurveyNotice } from "./survey.ts";
export { isSupervisionRequest, watchInstruction, observeWatch, type WatchState, type WatchSignal } from "./watchdog.ts";
import { stopQuestion } from "./intervention.ts";
export { resolveIntervention, interventionAtStop, interventionDeliveryNotice, interventionNotice,
  wechatDecisionBrief, wechatDecisionReference, wechatDecisionProblem,
  type InterventionCommand, type InterventionStop } from "./intervention.ts";
export type { WatchClock, WatchCommand, WatchGoal, WatchOutcome } from "./watch-conditions.ts";
import { expressionPrompt } from "./expression.ts";
import { taskMemoryPrompt } from "./task-memory.ts";
export { isTaskMemoryTurn, taskMemoryInstruction, type TaskMemoryInstruction } from "./task-memory.ts";
import { assignmentNotice, dispatchClarification, isTarget, object, projectFacts, readingPrompt } from "./progress-context.ts";
export { assignmentNotice };
export { expressionForTurn, expressionPrompt } from "./expression.ts";
export { wechatActive, wechatWindow, type WechatWindow } from "./wechat-window.ts";
export const MISHU_HOST_API_VERSION = 1;

// A tool-free harness supplies verified Host responses, never a provider's
// choice of target. Stale or ambiguous facts do not enter the native context.
export function foregroundContext(status: unknown, question: string, reading?: unknown): string {
  if (!object(status) || status.schemaVersion !== MISHU_HOST_API_VERSION ||
      status.selected !== true || status.enabled !== true ||
      (status.origin !== undefined && status.origin !== "user-intent") ||
      typeof status.revision !== "number" || !Number.isSafeInteger(status.revision) ||
      !Array.isArray(status.targets) || status.targets.length > 10 || !status.targets.every(isTarget)) return "";
  const roster = rosterPrompt(status.targets, question, status.revision, status.addition);
  if (roster) return readingPrompt(expressionPrompt(status.expression)) + "\n" + roster;
  if (status.survey === "posted" || status.survey === "empty")
    return readingPrompt(expressionPrompt(status.expression), undefined, undefined, undefined, status.survey);
  if (status.intervention !== undefined)
    return readingPrompt(expressionPrompt(status.expression), undefined, undefined, undefined, undefined, status.intervention);
  if (status.watch === "watch" || status.watch === "stop") return readingPrompt(expressionPrompt(status.expression), undefined, undefined, status.watch);
  const memory = taskMemoryPrompt(status.targets, question, status.revision, status.memory);
  if (memory) return readingPrompt(expressionPrompt(status.expression)) + "\n" + memory;
  const instruction = resolveAssignment(status.targets, question);
  if (instruction) return readingPrompt(expressionPrompt(status.expression), undefined,
    assignmentNotice(reading, status.revision, instruction.id));
  const id = resolveProgressQuestion(status.targets, question);
  const facts = id && object(reading) ? projectFacts(reading, status.revision, id) : undefined;
  return readingPrompt(expressionPrompt(status.expression), facts) + (facts ? "" : dispatchClarification(question));
}

export interface TargetIdentity {
  readonly id: string;
  readonly title: string;
}

export function recentTargets<T extends { id: string; lastCommunicationAt: number }>(
  targets: readonly T[], selectedIds: readonly string[] = [],
): T[] {
  const sorted = [...targets].sort((a, b) =>
    b.lastCommunicationAt - a.lastCommunicationAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const directory = new Map<string, T>();
  for (const row of sorted) if (!directory.has(row.id)) directory.set(row.id, row);
  // Count the latest ten before suppressing overlaps with the confirmed list.
  const latest = Array.from(directory.keys()).slice(0, 10);
  return Array.from(new Set([...selectedIds, ...latest])).flatMap(id => {
    const row = directory.get(id);
    return row ? [row] : [];
  });
}

export function validSelection(selectedIds: readonly string[]): boolean {
  return selectedIds.length <= 10 && new Set(selectedIds).size === selectedIds.length;
}

export function attentionState(selectedIds: readonly string[], id: string, watchedIds: readonly string[] = []): 1 | 2 | 3 {
  return !selectedIds.includes(id) ? 1 : watchedIds.includes(id) ? 3 : 2;
}

export function progressTarget(selectedIds: readonly string[], id: string): string | undefined {
  return id && attentionState(selectedIds, id) === 2 ? id : undefined;
}

// Classify historical prompts even after their targets leave the directory.
// Recognizing a question alone never grants access to any conversation.
export function isProgressQuestion(question: string): boolean {
  return !!progressLabels(question)?.size;
}

export function resolveProgressQuestion(targets: readonly TargetIdentity[], question: string): string | undefined {
  const matches = new Set<string>();
  // Preserve complete-label precedence within each parse, but compare the
  // literal request and the version with a request prefix removed.
  for (const group of progressLabelGroups(question) ?? []) {
    for (const name of group) {
      const labels = new Set([name, ...(name.startsWith("我的") ? [name.slice(2)] : [])]);
      const unbook = (value: string) => value.startsWith("《") && value.endsWith("》")
        ? value.slice(1, -1) : value;
      const ids = new Set(targets.filter(t => labels.has(t.id) ||
        [...labels].some(label => unbook(t.title) === unbook(label))).map(t => t.id));
      if (ids.size) {
        for (const id of ids) matches.add(id);
        break;
      }
    }
  }
  return matches.size === 1 ? matches.values().next().value : undefined;
}

// Only resolve complete direct instructions. The caller still has to prove
// owner origin, membership and bindings using the complete account directory.
export function resolveAssignment(targets: readonly TargetIdentity[], question: string) {
  if (typeof question !== "string" || question.length > 4000) return;
  const text = question.trim();
  const revoke = text.match(/^(?:请)?(?:撤销|取消)给(.+?)的派工[。！!]?$/u);
  const receipt = text.match(/^(?:请)?查询(.+?)派工回执[。？?]?$/u);
  const name = (revoke ?? receipt)?.[1].trim();
  if (name) {
    const matches = targets.filter(t => t.id === name || t.title === name);
    if (matches.length !== 1) return;
    const id = matches[0].id;
    return revoke ? { action: "revoke" as const, id } : { action: "receipt" as const, id };
  }
  const dispatch = dispatchTarget(targets,text);
  if (!dispatch) return;
  const {id} = dispatch;
  const scope = assignmentScope(dispatch.work);
  const work = scope?.work;
  if (!work?.trim() || work.startsWith("/") || withholdsExecution(work)
    || /[？]|[?](?:\s|$)|(?:吗|么|呢|如何|怎么样|可不可以|能不能)[。！!]*$/u.test(work)
    || /^(?:请问|为什么|为何|怎么|是否|能否|可否|可不可以|能不能|有没有)/u.test(work)
    // Check every supported instruction form before forwarding the body.
    // The second recipient may be absent from this caller's directory.
    || /(?:派工给|派发给|交给).+?[：:]|(?:让|授权).+?执行\s*[：:]|(?:^|[，,；;。.!！])\s*(?:请)?让.+?审(?:查|核|阅)?(?:提交|指定提交)\s*[0-9a-f]{7,40}(?=$|[\s，,。；;！!])/iu.test(work)
    || /^(?:进度|进展|状态|何时完成)|^(?:完成|结束|停下)(?:以)?后(?:请)?(?:通知|告诉|汇报)/u.test(work)) return;
  return { action: "dispatch" as const, id, work, ...(scope?.goal && {goal:true as const}) };
}

// Without a matching Host receipt a model's conversational reply is not
// evidence of delivery. Do not echo guesses, names or unselected IDs.
export function wechatDecisionClarification(text:string) {
  if (stopQuestion.test(text.trim().replace(/[?？。！!]+$/u,"")))
    return "未核实这次停顿。请核对已关注任务的完整 ID 后重新询问。";
  if (/^(?:请)?(?:(?:派工给|派发给|交给).+[：:]|(?:让|授权).+执行\s*[：:]|查询.+派工回执|(?:撤销|取消)给.+的派工)/u.test(text.trim()))
    return "未核实派工结果。请核对已关注任务的完整 ID 和明确指令。可先查询派工回执，避免重复派工。";
  if (/^(?:请)?(?:授权(?:你)?(?:按原计划)?解决|(?:撤销|取消).+的解阻授权)/u.test(text.trim()))
    return "未核实解阻授权。请指定已关注任务的完整 ID 和阻塞原因。";
}

export function wechatReplyNotice(event: {kind:"unselected"; question:string} | {kind:"correction"; answer:string}): string {
  if (event.kind === "correction") return "本轮微信答复以核对结果为准。\n" + event.answer;
  return wechatDecisionClarification(event.question) ?? "未核实这项进展。请核对已关注任务的完整 ID 后重新询问。";
}

// The Host verifies the original action and chooses the delivery channel.
// The notice needs no account metadata, user text or receipt identifier.
export function queuedActionRefusal(): string {
  return "无法核实这条排队消息原来的目标或授权，未执行。请核对完整 ID 后重新发送。";
}
