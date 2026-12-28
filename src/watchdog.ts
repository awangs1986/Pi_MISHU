import type { TargetIdentity } from "./core.ts";
import { interventionRequest, wechatDecisionReference } from "./intervention.ts";
import { datedWatch, metGoals, type WatchClock, type WatchCommand, type WatchGoal, type WatchOutcome } from "./watch-conditions.ts";

export interface WatchState {
  run: string;
  interval: number;
  waiting: boolean;
}

export type WatchSignal =
  | {kind: "working"; run: string}
  | {kind: "waiting"; run: string; reason: "native" | "text" | "failed"; detail: string;
      goals?: readonly WatchGoal[]; outcomes?: readonly WatchOutcome[]; intervention?: string};

// Only the Host sees native diagnostics. A failed turn is never a request
// for input, an intervention opportunity or evidence of a completed goal.
const failureReasons = new Map([
  ["rate_limit", "模型服务已限流"],
  ["authentication", "模型服务认证未通过"],
  ["upstream", "上游服务返回错误"],
  ["timeout", "请求超时"],
]);

// A trusted resume closes a waiting interval. Repeated questions, answers
// replayed on reconnect and terminal events for other runs cannot open one.
export function observeWatch(previous: WatchState | undefined, signal: WatchSignal):
    {state: WatchState; report?: string; completed?: string[]} {
  const state = previous ?? {run: signal.run, interval: 0, waiting: false};
  if (signal.kind === "working")
    return {state: {...state, run: signal.run, waiting: false}};
  if (signal.run !== state.run || state.waiting) return {state};
  const next = {...state, waiting: true, interval: state.interval + 1};
  const goals = signal.goals ?? [];
  if (signal.reason === "failed") {
    const cause = failureReasons.get(signal.detail) ?? "具体原因无法确认，请到原对话核对错误详情";
    return {state:next, report:"本轮运行失败，" + cause + "。" +
      (goals.length ? "尚未核实目标达成。" : "") + "我会继续监督，等待您的指令。"};
  }
  const reason = signal.reason === "native" ? "正在等您在原对话中答复" : "本轮已停下，正在等待文字输入";
  const detail = signal.detail.trim().replace(/\s+/gu, " ");
  const excerpt = detail.length > 360 ? "…" + detail.slice(-360) : detail;
  const done = signal.reason === "text" ? metGoals(goals, signal.outcomes ?? []) : [];
  const remaining = goals.length - done.length;
  if (done.length) {
    const labels = done.map(goal => "「" + goal.objective + "」").join("、").slice(0,800);
    return {state:next, completed:done.map(goal => goal.id),
      report:"已完成" + labels + "。已核对原对话的验收记录。" +
        (remaining ? "还有 " + remaining + " 项缺少验收证据，将继续监督。" : "")};
  }
  return {state:next,
    report: reason + (excerpt ? "。「" + excerpt + "」" : "。对方没有提供更多说明。") +
      (remaining ? "仍缺少目标达成的验收证据，将继续监督。" + (signal.intervention ?? "等待您的指令。") : "")};
}

function watchRequest(text: string) {
  if (!text || text.length > 600) return;
  const request = text.trim().replace(/[。！!]+$/u, "").trim()
    .replace(/^(?:请|麻烦)?(?:你)?(?:帮我|给我|为我)?\s*/u, "");
  const stop = request.match(/^(?:停止|结束|取消|叫停|停掉)\s*(?:对\s*(.+?)\s*的\s*(?:持续关注|持续监督|监督)|(?:持续关注|持续监督|监督)\s*(.+))$/u);
  const finish = request.match(/^(?:(?:持续关注|持续监督)\s*)?(.+?)[，,]?\s*完成(?:\s*「([^「」\n]+)」)?\s*(?:以|之)?后[，,]?\s*(?:请)?(?:告诉我|通知我|提醒我|给我汇报|向我汇报|汇报给我)$/u);
  const start = request.match(/^(?:持续关注|持续监督|一直关注|一直监督)\s*(.+?)(?:[，,]?\s*直到我叫停)?$/u);
  const label = (stop?.[1] ?? stop?.[2] ?? finish?.[1] ?? start?.[1])?.trim();
  if (!label || /[?？]$/u.test(label)) return;
  return {label, start, stop, finish};
}

// A syntax match only indicates when the scoped directory may be needed.
// The same parsers perform the detailed resolution after the Host supplies it.
export function isSupervisionRequest(text: string): boolean {
  return typeof text === "string" && !!(watchRequest(text) || interventionRequest(text) || wechatDecisionReference(text));
}

// The Host supplies the complete scoped directory for disambiguation, and
// only a direct user turn. A model, target or quoted request cannot grant it.
export function watchInstruction(directory: readonly TargetIdentity[], selected: readonly string[], text: string,
    clock?: WatchClock): WatchCommand | undefined {
  const request = watchRequest(text);
  if (!request) return;
  const {label, start, stop, finish} = request;
  const timed = !finish && start ? datedWatch(label,clock) : undefined;
  if (timed && directory.some(t => t.id === label || t.title === label)) return;
  const exact = (timed?.name ?? label).replace(/^(?:「(.+)」|“(.+)”|"(.+)")$/u, "$1$2$3");
  const matches = directory.filter(t => t.id === exact || t.title === exact);
  if (matches.length !== 1 || !selected.includes(matches[0].id)) return;
  if (finish) {
    const objective = finish[2]?.trim();
    if (stop || (finish[2] && !objective)) return;
    return {id:matches[0].id,action:"watch",completion:true,...(objective && {objective})};
  }
  return {id: matches[0].id, action: stop ? "stop" : "watch",
    ...(timed && {until:timed.until, timeZone:timed.timeZone})};
}
