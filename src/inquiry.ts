import { expressionEdit } from "./expression.ts";
import { stopQuestion } from "./intervention.ts";

// Match the whole request. A partial title, a negative instruction or quoted
// example must never accidentally resolve to a shorter selected name.
const queryForms = [
  stopQuestion,
  /^(.+?)\s*(?:进展|进度|状态|情况)(?:(?:怎么样|如何|怎样|咋样)了?|到哪了|是什么|是什么样的|呢|吗)?$/u,
  /^(.+?)\s*(?:现在|最近|目前)?(?:做到哪(?:里|一步)?了|进行到哪(?:里|一步)?了|进展到哪(?:里|一步)?了|怎么样了|如何了|完成了吗|什么进展|什么情况)$/u,
  /^(?:进展|进度|状态|情况)\s*[：:]\s*(.+)$/u,
  /^(?:(?:what(?:'s| is) the|show(?: me)?|check)\s+)?(?:status|progress)(?: of| for| on)?[: ]+\s*(.+)$/iu,
  /^(.+?)\s+(?:status|progress)$/iu,
];

// An absent result rules out an inquiry. An empty set leaves room for
// general questions without naming a particular target.
export function progressLabelGroups(question: string) {
  if (typeof question !== "string" || question.length > 1200 || expressionEdit(question)) return;
  const original = question.trim().replace(/[?？。！!]+$/u, "").trim();
  const query = original
    .replace(/^(?:请|麻烦)?(?:你)?(?:帮我|给我|为我)?(?:查一下|查看一下|查查|查询|查下|看看|看一下|看下|查看|汇报一下|汇报|告诉我|说说|简报|了解一下|查|看)\s*/u, "");
  if (/^(?:请|麻烦)?(?:你)?(?:先|暂时)?(?:不要|不许|不用|别|禁止|无需|不必|请勿|勿)/u.test(query)) return;
  const groups: Set<string>[] = [];
  for (const input of new Set([original, query])) {
    const names = new Set<string>();
    const addLabel = (label: string) => {
      if (label) names.add(label.replace(/^(?:「(.+)」|“(.+)”|"(.+)"|【(.+)】)$/u, "$1$2$3$4"));
    };
    for (const pattern of queryForms) {
      const label = input.match(pattern)?.[1].trim();
      if (!label) continue;
      // Keep the complete label first, including words such as 任务 or 项目.
      addLabel(label);
      const bare = label.replace(/(?:的?(?:目前|最近|现在|当前|最新|今天)的?|的)$/u, "").trim();
      addLabel(bare);
      addLabel(bare.replace(/^(?:任务|项目|对话)(?:\s*ID)?\s*[：:]?\s*/iu, ""));
    }
    groups.push(names);
  }
  return groups;
}

export function progressLabels(question: string) {
  const groups = progressLabelGroups(question);
  return groups && new Set(groups.flatMap(group => [...group]));
}

type Fact = { text: string; truncated?: boolean };
type Entry = Fact & { role: "user" | "assistant" };
type Gap = "truncated" | "missing" | "conflict";

// Only the reply to the most recent user objective is current. Avoid treating
// silence, a bare acknowledgement or a future promise as a progress report.
function substantive(text: string) {
  const placeholder = /^(?:好的?|明白了?|收到(?:了)?|了解|嗯|OK|acknowledged|got it|我(?:先|会|将)?(?:去)?(?:看一下|查一下|看看|处理|开始|检查一下)|稍等|暂无(?:进展信息|记录|消息)|不知道|不清楚|未知|unknown|暂无可核实的进展)$/iu;
  // Only dismiss a reply if every clause is empty or a known placeholder.
  // Leave the complete text intact when comparing any substantive result.
  return text.split(/[，,。！？.!?…；;\n]+/u).some(part => !!part.trim() && !placeholder.test(part.trim()));
}

// Compare presentation only. Keep token boundaries, line breaks, questions
// and ellipses, and leave the original evidence intact for the report.
function comparable(text: string) {
  const value = text.trim();
  // A path can contain literal spaces and dots. A period after a digit or
  // Latin letter might belong to a number, version or abbreviation.
  if (/[\\/]/u.test(value)) return value;
  return value.replace(/ {2,}/gu, " ").replace(/(?<=[\p{L}\p{N}])。$|(?<=\p{Script=Han})\.$/u, "");
}

export function progressGap(entries: readonly Entry[], work?: Fact): Gap | undefined {
  const last = entries.at(-1);
  const reply = last?.role === "assistant" ? last : undefined;
  if (reply?.truncated || work?.truncated) return "truncated";
  if (!reply || !substantive(reply.text)) return work && substantive(work.text) ? undefined : "missing";
  if (work && substantive(work.text) && comparable(work.text) !== comparable(reply.text)) return "conflict";
}

export function progressStatus(gap: unknown, contact: unknown) {
  const reason = gap === "truncated" ? "最新记录被截断" : gap === "conflict" ? "工作记录与对话不一致"
    : gap === "missing" ? "缺少关键进展" : gap === "unknown" ? "记录来源无法核实" : undefined;
  if (!reason) return;
  const status = contact === "waiting" ? "已向该 Agent 询问一次，等待回信。"
    : contact === "approval" ? "待批准，尚未询问。"
    : contact === "model" ? "无法核实补问模型，尚未询问。"
    : contact === "queued" ? "Agent 正忙，询问已排队，尚未发送。"
    : contact === "permission" ? "Agent 正等待用户审批，询问已排队，尚未发送。"
    : contact === "uncertain" ? "询问是否送达尚不明确，不自动重发。"
    : contact === "busy" ? "已有询问或其他任务在处理，本次未另发询问。"
    : "无法安全联系该 Agent，请查看原对话。";
  return reason + "。" + status;
}

export function progressNotice(gap: unknown, contact: unknown) {
  const status = progressStatus(gap, contact);
  return status && status + "请先汇报已知事实与该 Agent 当前状态。";
}
