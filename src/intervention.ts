import type { TargetIdentity } from "./core.ts";

export const stopQuestion = /^(.+?)\s*(?:为什么停(?:下)?了|为什么受阻|卡在哪(?:里)?了?|阻塞原因(?:是什么)?)$/u;

export type InterventionCommand = {action:"allow"; id:string; problem:string} | {action:"revoke"; id:string};

export function interventionRequest(text: string) {
  if (typeof text !== "string" || text.length > 600 || /[\r\n]/u.test(text)) return;
  const request = text.trim();
  const allow = request.match(/^(?:请)?授权(?:你)?(?:按原计划)?解决\s*([^「」]+?)\s*的阻塞「([^「」]{1,120})」[。！!]?$/u);
  const revoke = request.match(/^(?:请)?(?:撤销|取消)\s*([^「」]+?)\s*的解阻授权[。！!]?$/u);
  const label = (allow ?? revoke)?.[1].trim();
  if (!label) return;
  return {label, allow, revoke};
}

// This parser is for the authenticated original user text. A named problem
// alone is never sufficient without a live, unambiguous plan at the Host.
export function resolveIntervention(directory: readonly TargetIdentity[], selected: readonly string[],
    text: string): InterventionCommand | undefined {
  const request = interventionRequest(text);
  if (!request) return;
  const {label, allow, revoke} = request;
  const matches = directory.filter(t => t.id === label || t.title === label);
  if (matches.length !== 1 || !selected.includes(matches[0].id)) return;
  const id = matches[0].id;
  if (revoke) return {action:"revoke", id};
  const problem = allow?.[2].trim();
  if (problem) return {action:"allow", id, problem};
}

export interface InterventionStop {
  plan: string;
  problem: string;
  detail: string;
  samePlan: boolean;
  spent: boolean;
}

// Only status tags from this direct turn enter the transient projection.
export function interventionNotice(value:unknown) {
  if (value === "expired") return "解阻编号已失效或不匹配，未变更授权。请重新询问这项工作。";
  if (value === "armed") return "已记录本项解阻授权。只在原计划遇到指定阻塞时尝试一次，不代答原生审批。";
  if (value === "attempt") return "已登记一次解阻尝试，可查询派工回执。是否解决仍待核实。";
  if (value === "revoked") return "已撤销本项解阻授权。保留监督，已送达的工作不会被中断。";
  if (value === "refused") return "未变更解阻授权。请核对完整任务 ID、唯一未完成的计划和已有授权。";
}

// A reference identifies a pending question. A bare code, a quoted brief
// or a yes/no question is never a user's instruction to act.
export function wechatDecisionReference(text:string) {
  return text.trim().match(/^授权解阻[ \t]+([a-f0-9]{12})[。！!]?$/u)?.[1];
}

// A compact, explicit blocker label can be shown in full before the user
// decides. Never copy paragraphs of target output into a new assignment.
export function wechatDecisionProblem(detail:string) {
  const label = detail.trim().match(/^(?:阻塞|阻塞原因|失败原因|受阻原因)\s*[：:]\s*([\p{L}\p{N}_ -]{1,60})[。！!]?$/u)?.[1].trim();
  if (label && !/授权|审批|派工|转派|忽略|绕过|跳过|执行/u.test(label)) return label;
}

export function interventionDeliveryNotice(state:"uncertain"|"refused") {
  return state === "uncertain"
    ? "未能确认本次解阻的投递回执，不会自动重发。请核对原对话后决定下一步。"
    : "未能送出本次解阻指令。请核对原对话的状态后决定下一步。";
}

// Display only. The caller supplies the verified wait, never an arbitrary
// assistant message or the phone user's account of a previous stop.
export function wechatDecisionBrief(target: TargetIdentity, stop: {
  reason:"text"|"native"; detail:string; plan?:string; attempted?:string; reference?:string; namesake?:boolean;
}) {
  const excerpt = (text:string, max:number) => {
    const line = text.trim().replace(/\s+/gu," ");
    return line.length > max ? line.slice(0,max-1) + "…" : line;
  };
  const id = stop.namesake || stop.reference ? " · " + target.id : "";
  const label = "【" + excerpt(target.title,32) + id + "】";
  if (stop.reason === "native") return label + "已停下，正在等您确认。\n「" +
    excerpt(stop.detail,120) + "」\n请在原对话亲自答复。";
  const detail = excerpt(stop.detail,120);
  if (!stop.plan) return label + "已停下。\n对方说明「" + detail + "」\n尚未核实原计划，请您决定下一步。";
  const decision = stop.attempted
    ? "「" + excerpt(stop.attempted,48) + "」的一次解阻授权已用，请您决定下一步，不再自动重试。"
    : "是否允许按原计划尝试解决一次？";
  const reply = !stop.attempted && stop.reference && /^[0-9a-f]{12}$/u.test(stop.reference) && wechatDecisionProblem(stop.detail)
    ? "\n同意请回复“授权解阻 " + stop.reference + "”。" : "";
  return label + "已停下，尚未核实目标是否达成。\n" +
    "原计划「" + excerpt(stop.plan,64) + "」\n" +
    "对方说明「" + detail + "」\n" + decision + reply;
}

// The receipt belongs to the original authorization, not to a run, wording
// or engine. A changed description can never renew it. Only user-approved
// text enters the work request. The target's output stays in the report.
export function interventionAtStop(stop: InterventionStop): {notice:string; work?:string} {
  const {problem, plan, detail} = stop;
  if (stop.samePlan && stop.spent) return {notice:"「" + problem + "」的一次解阻授权已用。尚未核实目标达成，请您决定下一步，不再自动重试。"};
  const reason = detail.trim().replace(/^(?:阻塞|阻塞原因|失败原因|受阻原因)\s*[：:]\s*/u, "")
    .replace(/[。！!]$/u, "").trim();
  if (!stop.samePlan || !problem || !plan || problem !== reason)
    return {notice:"未能核对同一计划和阻塞，未介入，请您决定下一步。"};
  return {
    notice:interventionNotice("attempt")!,
    work:"原计划：" + plan + "\n仅针对「" + problem + "」，核对上次失败和已做尝试，按原计划排除该阻塞一次并验证结果。" +
      "保留全部约束和验收条件，不得跳过验收、改走其他路径、转派或再次重试。若仍受阻，停下说明原因和待决定事项。",
  };
}
