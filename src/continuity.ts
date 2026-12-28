import { randomUUID } from "node:crypto";
import { mkdir, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

export type MishuAgentRuntimeStatus = "idle" | "working" | "blocked" | "done" | "unknown";

export interface MishuAgentSnapshot {
  workspaceId: string;
  workspaceLabel: string;
  paneId: string;
  agent: string;
  cwd: string;
  status: MishuAgentRuntimeStatus;
  sessionId?: string;
  sessionFile?: string;
  taskSummary?: string;
  observedAt: string;
  revision?: number;
  stateChangeSeq?: number;
}

export interface HandoffInput {
  cwd: string;
  sessionId?: string;
  sessionFile?: string;
  taskSummary?: string;
  decisions?: string[];
  nextActions?: string[];
  agents?: MishuAgentSnapshot[];
  handoffCommand?: string;
}

export interface HandoffSummary {
  version: 1;
  generatedAt: string;
  path: string;
  cwd: string;
  sessionId?: string;
  sessionFile?: string;
}

export interface ContinuityManagerOptions {
  stateDir?: string;
  keep?: number;
  now?: () => Date;
}

function shellQuote(value: string): string {
  return `'${value.replaceAll("'", `'\\''`)}'`;
}

export function redactContinuityText(value: string): string {
  return value
    .replace(/-----BEGIN [^-]+PRIVATE KEY-----[\s\S]*?-----END [^-]+PRIVATE KEY-----/giu, "<REDACTED PRIVATE KEY>")
    .replace(/((?:API[_-]?KEY|ACCESS[_-]?KEY|PRIVATE[_-]?KEY|TOKEN|PASSWORD|PASSWD|SECRET|COOKIE|AUTHORIZATION)\s*[=:]\s*)(?:"[^"]*"|'[^']*'|\S+)/giu, "$1<REDACTED>")
    .replace(/(https?:\/\/[^\s:@/]+:)[^\s@/]+@/giu, "$1<REDACTED>@");
}

async function atomicWrite(path: string, content: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  const temporary = `${path}.${process.pid}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, content, { encoding: "utf8", mode: 0o600 });
    await rename(temporary, path);
  } catch (error) {
    await rm(temporary, { force: true }).catch(() => undefined);
    throw error;
  }
}

function compactTimestamp(date: Date): string {
  return date.toISOString().replace(/[-:.]/gu, "");
}

function listSection(title: string, values: string[] | undefined): string[] {
  if (values === undefined || values.length === 0) return [`## ${title}`, "", "- （无）"];
  return [`## ${title}`, "", ...values.map((value) => `- ${redactContinuityText(value)}`)];
}

function renderAgents(agents: MishuAgentSnapshot[]): string[] {
  if (agents.length === 0) return ["- （快照中没有 Agent）"];
  return agents.map((agent) => {
    const session = agent.sessionFile ?? agent.sessionId ?? "unavailable";
    return `- ${redactContinuityText(agent.workspaceLabel)} · ${agent.paneId} · ${agent.status} · cwd=${shellQuote(agent.cwd)} · session=${shellQuote(session)}`;
  });
}

export class ContinuityManager {
  readonly stateDir: string;
  private readonly keep: number;
  private readonly now: () => Date;

  constructor(options: ContinuityManagerOptions = {}) {
    this.stateDir = options.stateDir ?? join(homedir(), ".local", "state", "mishu");
    this.keep = Math.max(1, Math.floor(options.keep ?? 20));
    this.now = options.now ?? (() => new Date());
  }

  async createHandoff(input: HandoffInput): Promise<HandoffSummary> {
    const generatedAt = this.now().toISOString();
    const handoffDir = join(this.stateDir, "handoffs");
    const path = join(handoffDir, `handoff-${compactTimestamp(new Date(generatedAt))}.md`);
    const resumeCommand = input.sessionFile === undefined
      ? `cd ${shellQuote(input.cwd)} && pi`
      : `cd ${shellQuote(input.cwd)} && pi --session ${shellQuote(input.sessionFile)}`;
    const handoffCommand = input.handoffCommand?.trim() || "/mishu handoff";
    const markdown = redactContinuityText([
      "# Mishu Handoff v1",
      "",
      `- Generated: ${generatedAt}`,
      `- Working directory: ${shellQuote(input.cwd)}`,
      `- Pi session ID: ${input.sessionId ?? "unavailable"}`,
      `- Pi session file: ${input.sessionFile === undefined ? "unavailable" : shellQuote(input.sessionFile)}`,
      "",
      "## Current task",
      "",
      input.taskSummary?.trim() || "（未提供任务摘要）",
      "",
      ...listSection("Decisions", input.decisions),
      "",
      ...listSection("Next actions", input.nextActions),
      "",
      "## Herdr Agent snapshot",
      "",
      ...renderAgents(input.agents ?? []),
      "",
      "## Resume command",
      "",
      "```bash",
      resumeCommand,
      "```",
      "",
      "## Create a fresh handoff",
      "",
      "```text",
      handoffCommand,
      "```",
      "",
      "> Restoring context does not grant permission to start, modify, stop, or reassign work.",
      "",
    ].join("\n"));

    const summary: HandoffSummary = {
      version: 1,
      generatedAt,
      path,
      cwd: input.cwd,
      ...(input.sessionId === undefined ? {} : { sessionId: input.sessionId }),
      ...(input.sessionFile === undefined ? {} : { sessionFile: input.sessionFile }),
    };
    await atomicWrite(path, markdown);
    await atomicWrite(join(handoffDir, "latest.md"), markdown);
    await atomicWrite(join(handoffDir, "latest.json"), `${JSON.stringify(summary, null, 2)}\n`);
    await this.rotate(handoffDir);
    return summary;
  }

  async latestHandoff(): Promise<HandoffSummary | undefined> {
    try {
      const value = JSON.parse(await readFile(join(this.stateDir, "handoffs", "latest.json"), "utf8")) as HandoffSummary;
      return value.version === 1 && typeof value.path === "string" ? value : undefined;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
      throw error;
    }
  }

  private async rotate(handoffDir: string): Promise<void> {
    const files = (await readdir(handoffDir))
      .filter((name) => /^handoff-.*\.md$/u.test(name))
      .sort()
      .reverse();
    await Promise.all(files.slice(this.keep).map((name) => rm(join(handoffDir, name), { force: true })));
  }
}
