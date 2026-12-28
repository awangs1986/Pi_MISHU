import { progressGap, progressStatus } from "./inquiry.ts";

// The Host proves that this is the complete, authenticated user message.
// Quoted examples, exclusions and compound instructions do not match.
export function surveyIntent(question: string) {
  if (typeof question !== "string" || question.length > 160) return;
  const approval = /^(批准|停止)复盘补问\s+([a-f0-9]{12})[。！!]?$/u.exec(question.trim());
  if (approval) return { action: approval[1] === "批准" ? "approve" as const : "stop" as const, token: approval[2] };
  const input = question.trim().replace(/[。！!？?]+$/u, "").trim()
    .replace(/^(?:请|麻烦)?(?:你)?(?:帮我|给我|为我)?(?:看看|看一下|汇报一下|汇报|说说|查一下)?\s*/u, "");
  const review = { action: "review" as const };
  if (/^(?:全局复盘|复盘(?:一下|下)?全局(?:情况|进展|进度)?|全局(?:情况|进展|进度)(?:如何|怎么样|怎样|呢)?)$/u.test(input)) return review;
  const scope = /^(复盘(?:一下|下)?)?(?:(?:全部|所有)(?:我)?(?:已)?关注的?|我(?:已)?关注的(?:全部|所有)?|关注名单(?:里|中)?的?)(?:任务|工作|对话|项目|项)?的?/u.exec(input);
  if (!scope) return;
  const rest = input.slice(scope[0].length);
  if (!rest && scope[1]) return review;
  if (/^(?:最新|当前|目前)?(?:情况|进展(?:情况)?|进度|状态)(?:如何|怎么样|怎样|呢|和下一步(?:需要做什么)?)?$/u.test(rest)
    || /^(?:怎么样|怎样)了?$/u.test(rest)) return review;
}

export interface SurveyItem {
  id: string;
  title: string;
  engine: string;
  watching: boolean;
  status: "running" | "idle" | "permission" | "interrupted" | "unknown";
  entries: readonly { role: "user" | "assistant"; text: string; at?: string; truncated?: boolean }[];
  gap?: string;
  contact?: string;
  model?: string;
}

// One entry per verified, contactable gap, in roster order. The Host owns
// capability checks, the approval ledger and the final limit on starts.
export function surveyContactPlan(candidates: readonly {model?:string}[]): ("ask"|"approval"|"model")[] {
  return candidates.map(row => candidates.length === 1 ? "ask" : row.model ? "approval" : "model");
}

export type SurveyNotice =
  | {kind:"heading"; askedAt:string; reportedAt:string}
  | {kind:"unavailable"}
  | {kind:"approved"|"stopped"|"uncertain"; token:string}
  | {kind:"waiting"|"queued"; token:string; id:string};

export function surveyNotice(event: SurveyNotice): string {
  if (event.kind === "heading") return "全局复盘（提问 " + event.askedAt + "，首报 " + event.reportedAt + "）\n\n";
  if (event.kind === "unavailable") return "没有可执行的补问操作，请核对复盘编号和当前状态。";
  const prefix = "复盘补问 " + event.token + " · ";
  switch (event.kind) {
    case "approved": return prefix + "已批准。按名单顺序补问，一次只联系一个对话。";
    case "stopped": return prefix + "已停止后续补问。已发送的询问仍可回信。";
    case "waiting": return prefix + event.id + " 已发出，等待回信。";
    case "queued": return prefix + event.id + " 等待原对话，已排队，尚未发送。";
    case "uncertain": return prefix + "已停止，发送或回信无法核实。请核对原对话，不自动重发。";
  }
}

const states = {
  running: "工作中", idle: "空闲", permission: "等用户审批", interrupted: "上轮中断", unknown: "运行状态待核实",
};

function excerpt(value: string, size: number) {
  const text = value.replace(/\s+/gu, " ").trim();
  return text.length <= size ? text : text.slice(0, size / 2) + "…" + text.slice(-size / 2);
}

function observation(label: string, entry: SurveyItem["entries"][number], limit: number) {
  return label + (entry.at ? "（" + entry.at.slice(0, 30) + "）" : "")
    + "：" + excerpt(entry.text, limit) + (entry.truncated ? "（已截断）" : "");
}

// Only rendered in the conversation. No raw row or report text enters an
// engine's instructions. Keep both ends of a long answer for its next step.
export function surveyReport(items: readonly SurveyItem[], approvalToken?: string) {
  if (!items.length) return "目前没有可复盘的关注项。";
  const lines = items.map(item => {
    const label = "【" + excerpt(item.title, 48) + " · " + item.id + " · " + item.engine + " · "
      + (item.contact === "approval" && item.model ? item.model + " · " : "")
      + (item.watching ? "持续关注" : "按需") + " · " + states[item.status] + "】";
    const entries = item.gap === "unknown" ? [] : item.entries;
    // An acknowledgement of the new objective leaves its progress unknown.
    // Attribute the last substantive update separately from that objective.
    const missing = item.gap === "missing";
    const reply = missing ? entries.filter(entry => entry.role === "user").at(-1) : entries.at(-1);
    const previous = missing ? entries.filter(entry =>
      entry.role === "assistant" && progressGap([entry]) !== "missing").at(-1) : undefined;
    const known = previous ? observation("此前 Agent 自报", previous, 192) + " " : "";
    const text = reply ? observation(reply.role === "assistant" ? "Agent 自报" : "最近要求", reply, known ? 64 : 256) : "";
    const status = progressStatus(item.gap, item.contact);
    return label + known + text + (status ? " " + status : "");
  });
  const count = items.filter(item => item.contact === "approval").length;
  if (count && approvalToken) {
    lines.push("只补问本次进展，最多 " + count + " 个待批准的对话，每项一次，并发 1。占用共享额度，可能产生额外模型费用。"
      + "全部答复后结束。遇到容量限制、模型不符或结果不明即停止。\n"
      + "同意请发送“批准复盘补问 " + approvalToken + "”。发送“停止复盘补问 " + approvalToken
      + "”可停止后续询问，已发送的仍可回信。");
  }
  return lines.join("\n\n");
}

// A shorter rendering is an option only for an unambiguous, complete
// result. The Host must still match it verbatim to the actual native reply.
export function wechatProgressReply(item: SurveyItem, namesake: boolean): string | {report:string; compact?:string} {
  const report = surveyReport([item]);
  if (item.gap) return report;
  const latest = item.entries.at(-1);
  return !namesake && latest?.role === "assistant" && !latest.truncated
    ? {report, compact:item.title + latest.text} : {report};
}
