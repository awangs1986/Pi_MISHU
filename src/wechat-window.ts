import { progressLabels } from "./inquiry.ts";
import { surveyIntent } from "./survey.ts";

// The Host authenticates and de-duplicates inbound messages first. IDs are
// opaque per-account request handles, never platform IDs or reply tokens.
export interface WechatWindow {
  readonly id: string;
  readonly lastUserAt: number;
}

type Event = { kind: "user"; id: string; at: number; text: string }
  | { kind: "report"; id: string; at: number };

const hour = 3_600_000;
const validTime = (value: number) => Number.isSafeInteger(value) && value > 0;

export function wechatActive(window: WechatWindow | undefined, id: string, now: number): boolean {
  return !!id && window?.id === id && validTime(window.lastUserAt) && validTime(now) &&
    now >= window.lastUserAt && now - window.lastUserAt <= hour;
}

// A direct question opens routing. Acknowledgements and statements can
// extend an existing conversation but cannot opt the user into reports.
function inquiry(text: string) {
  if (/^(?:收到|已阅|明白|知道了|好的|谢谢|[「【“]?仅信息通知|派工给|授权)/u.test(text)) return false;
  const labels = progressLabels(text);
  if (!labels) return false;
  if (labels.size) return true;
  if (surveyIntent(text)?.action === "review") return true;
  return /[?？]$|(?:进度|进展|复盘|状态|状况|情况|怎么样了?|如何|怎样|到哪(?:里|一步)?了|哪里|何时|哪些|多少|为什么|怎么|谁|吗|呢)[。！!]*$/u.test(text) ||
    /^(?:请问|请?帮我查|(?:请|帮我)?(?:查一下|查询|看看|汇报|复盘)|(?:进展|进度|状态|情况)\s*[：:])/u.test(text) ||
    /^(?:status|progress|review|how|what|where|when|why|who)\b|\b(?:status|progress)$/iu.test(text);
}

export function wechatWindow(
  previous: WechatWindow | undefined, event: Event, receivedAt: number,
): WechatWindow | undefined {
  if (event.kind !== "user" || !event.id || !event.text.trim() || !validTime(event.at) ||
      !validTime(receivedAt) || event.at > receivedAt || receivedAt - event.at > hour ||
      previous && event.at <= previous.lastUserAt) return previous;
  if (previous && wechatActive(previous, previous.id, event.at))
    return { id: previous.id, lastUserAt: event.at };
  return inquiry(event.text.trim()) ? { id: event.id, lastUserAt: event.at } : previous;
}
