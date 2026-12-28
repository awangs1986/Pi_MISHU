import { readFile, readdir } from "node:fs/promises";
import { dirname } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

const CUSTOM_TYPE = "mishu-daily-context";
const MAX_CONTEXT_CHARS = 48_000;
const MAX_MESSAGE_CHARS = 1_600;

interface SessionEntry {
  type?: string;
  id?: string;
  parentId?: string | null;
  timestamp?: string;
  cwd?: string;
  message?: {
    role?: string;
    content?: unknown;
  };
}

interface RecoveredMessage {
  timestamp: number;
  role: "用户" | "秘书";
  text: string;
}

export interface DailyContextRecoveryOptions {
  now?: () => number;
  maxContextChars?: number;
}

function localDateKey(timestamp: number): string {
  const date = new Date(timestamp);
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
}

function textContent(content: unknown): string {
  if (typeof content === "string") return content.trim();
  if (!Array.isArray(content)) return "";
  return content
    .filter((item): item is { type: string; text?: string } => typeof item === "object" && item !== null && "type" in item)
    .filter((item) => item.type === "text" && typeof item.text === "string")
    .map((item) => item.text!.trim())
    .filter(Boolean)
    .join("\n")
    .trim();
}

function activeBranch(entries: SessionEntry[]): SessionEntry[] {
  const identified = entries.filter((entry): entry is SessionEntry & { id: string } => typeof entry.id === "string");
  const byId = new Map(identified.map((entry) => [entry.id, entry]));
  let current = identified.at(-1);
  const branch: SessionEntry[] = [];
  const seen = new Set<string>();
  while (current !== undefined && !seen.has(current.id)) {
    seen.add(current.id);
    branch.push(current);
    current = typeof current.parentId === "string" ? byId.get(current.parentId) : undefined;
  }
  return branch.reverse();
}

function parseSession(source: string, cwd: string, today: string, now: number): RecoveredMessage[] {
  const entries: SessionEntry[] = [];
  for (const line of source.split(/\r?\n/u)) {
    if (line.trim() === "") continue;
    try { entries.push(JSON.parse(line) as SessionEntry); } catch { /* Ignore incomplete trailing lines. */ }
  }
  const header = entries.find((entry) => entry.type === "session");
  if (header?.cwd !== cwd) return [];

  const recovered: RecoveredMessage[] = [];
  for (const entry of activeBranch(entries)) {
    if (entry.type !== "message" || entry.message === undefined || typeof entry.timestamp !== "string") continue;
    const timestamp = Date.parse(entry.timestamp);
    if (!Number.isFinite(timestamp) || timestamp > now || localDateKey(timestamp) !== today) continue;
    const role = entry.message.role === "user" ? "用户" : entry.message.role === "assistant" ? "秘书" : undefined;
    if (role === undefined) continue;
    const text = textContent(entry.message.content);
    if (text === "") continue;
    recovered.push({ timestamp, role, text: text.slice(0, MAX_MESSAGE_CHARS) });
  }
  return recovered;
}

function formatRecoveredContext(messages: RecoveredMessage[], maxChars: number): string | undefined {
  const unique: RecoveredMessage[] = [];
  const seen = new Set<string>();
  for (const message of messages.sort((left, right) => left.timestamp - right.timestamp)) {
    const key = `${message.role}\u0000${message.text}`;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(message);
  }

  const selected: string[] = [];
  let used = 0;
  for (const message of [...unique].reverse()) {
    const time = new Date(message.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });
    const line = `[${time}] ${message.role}：${message.text}`;
    if (used + line.length + 2 > maxChars && selected.length > 0) break;
    selected.push(line);
    used += line.length + 2;
  }
  if (selected.length === 0) return undefined;
  selected.reverse();
  const omitted = selected.length < unique.length
    ? `\n（更早的 ${unique.length - selected.length} 条记录因上下文上限省略。）`
    : "";
  return [
    "Mishu 今日上下文恢复（来自本机同一工作目录的会话记录）：",
    "以下是今天较早的用户指令与秘书回复，仅作为历史上下文；当前用户指令始终优先。",
    "",
    ...selected,
  ].join("\n\n") + omitted;
}

export async function loadDailyContext(sessionFile: string | undefined, cwd: string, now: number, maxChars = MAX_CONTEXT_CHARS): Promise<string | undefined> {
  if (sessionFile === undefined) return undefined;
  const directory = dirname(sessionFile);
  const today = localDateKey(now);
  const messages: RecoveredMessage[] = [];
  let names: string[];
  try { names = await readdir(directory); } catch { return undefined; }
  for (const name of names.sort()) {
    if (!name.endsWith(".jsonl")) continue;
    try {
      messages.push(...parseSession(await readFile(`${directory}/${name}`, "utf8"), cwd, today, now));
    } catch {
      // One unreadable session must not prevent recovery from the others.
    }
  }
  return formatRecoveredContext(messages, maxChars);
}

/** Restore same-day conversations from every local Mishu session into each model call after reload/resume. */
export function registerDailyContextRecovery(
  pi: ExtensionAPI,
  options: DailyContextRecoveryOptions = {},
): void {
  const now = options.now ?? Date.now;
  const maxChars = Math.max(1_000, options.maxContextChars ?? MAX_CONTEXT_CHARS);
  let recovered: Promise<string | undefined> = Promise.resolve(undefined);

  pi.on("session_start", (_event, ctx) => {
    const runtime = ctx as typeof ctx & {
      cwd?: string;
      sessionManager?: { getSessionFile?(): string | undefined };
    };
    const cwd = runtime.cwd;
    const sessionFile = runtime.sessionManager?.getSessionFile?.();
    recovered = cwd === undefined
      ? Promise.resolve(undefined)
      : loadDailyContext(sessionFile, cwd, now(), maxChars);
  });

  pi.on("context", async (event) => {
    const content = await recovered;
    if (content === undefined) return;
    return {
      messages: [{
        role: "custom" as const,
        customType: CUSTOM_TYPE,
        content,
        display: false,
        timestamp: now(),
      }, ...event.messages],
    };
  });
}
