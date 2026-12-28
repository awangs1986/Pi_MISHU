export type ContextTrust = "trusted" | "untrusted";

export interface ContextSection {
  source: string;
  trust: ContextTrust;
  content: string;
}

export interface ContextComposition {
  systemPrompt: string;
  usage: Record<string, number>;
  omitted: string[];
}

export interface ContextComposerOptions {
  maxChars?: number;
  sourceBudgets?: Record<string, number>;
}

function sourceName(value: string): string {
  const normalized = value.trim().replace(/[^a-z0-9_-]+/giu, "-").replace(/^-+|-+$/gu, "");
  if (normalized === "") throw new Error("Context source name must not be empty");
  return normalized.slice(0, 80);
}

function safeContent(value: string): string {
  return value.replaceAll("</MISHU_CONTEXT>", "&lt;/MISHU_CONTEXT&gt;").replace(/\u0000/gu, "").trim();
}

function priority(section: ContextSection): number {
  if (section.source === "identity") return 0;
  if (section.trust === "trusted") return 1;
  if (section.source === "role") return 2;
  if (section.source === "memory") return 3;
  if (section.source === "history") return 4;
  if (section.source === "directory") return 5;
  return 6;
}

export class ContextComposer {
  private readonly maxChars: number;
  private readonly sourceBudgets: Record<string, number>;

  constructor(options: ContextComposerOptions = {}) {
    this.maxChars = Math.max(128, Math.floor(options.maxChars ?? 48_000));
    this.sourceBudgets = { ...options.sourceBudgets };
  }

  compose(baseSystemPrompt: string, sections: ContextSection[]): ContextComposition {
    const output = baseSystemPrompt.trim();
    if (output.length > this.maxChars) throw new Error("Base system prompt exceeds the Mishu context budget");
    const parts = output === "" ? [] : [output];
    const usage: Record<string, number> = {};
    const omitted: string[] = [];

    const ordered = sections
      .map((section, index) => ({ section, index }))
      .sort((left, right) => priority(left.section) - priority(right.section) || left.index - right.index)
      .map(({ section }) => section);

    for (const raw of ordered) {
      const source = sourceName(raw.source);
      const content = safeContent(raw.content);
      if (content === "") continue;
      const configured = Math.max(0, Math.floor(this.sourceBudgets[source] ?? this.maxChars));
      const open = `<MISHU_CONTEXT source="${source}" trust="${raw.trust}">\n`;
      const close = "\n</MISHU_CONTEXT>";
      const separator = parts.length === 0 ? "" : "\n\n";
      const used = parts.reduce((sum, part) => sum + part.length, 0) + Math.max(0, parts.length - 1) * 2;
      const available = this.maxChars - used - separator.length - open.length - close.length;
      const take = Math.min(content.length, configured, Math.max(0, available));
      if (take <= 0) { omitted.push(source); continue; }
      const selected = source === "history" ? content.slice(-take) : content.slice(0, take);
      parts.push(`${open}${selected}${close}`);
      usage[source] = selected.length;
      if (take < content.length) omitted.push(source);
    }

    return { systemPrompt: parts.join("\n\n"), usage, omitted };
  }
}
