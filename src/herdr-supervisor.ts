import { basename } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { StringEnum } from "./enum-schema.ts";
import { Type } from "typebox";
import type { AgentContactMode } from "./agent-contact-envelope.ts";
import { assertSafeAgentHandoffText } from "./message-bus.ts";

const DEFAULT_REPORT_LINES = 32;
const DEFAULT_WAIT_TIMEOUT_MS = 120_000;
const MAX_TRANSCRIPT_CHARS = 5_000;
const MAX_INSTRUCTION_CHARS = 4_000;

export type HerdrAgentStatus = "idle" | "working" | "blocked" | "done" | "unknown";
export type HerdrSupervisorAction = "report" | "inspect" | "instruct" | "wait";

export interface HerdrSupervisorInput {
  action: HerdrSupervisorAction;
  target?: string;
  instruction?: string;
  contactMode?: AgentContactMode;
  authorizationRef?: string;
  /** Structured cross-agent control intent for authorized execution. */
  controlAction?: "read-only-p0s-qa" | "dispatch" | "retry" | "steer" | "stop" | "deploy";
  includeOutput?: boolean;
  lines?: number;
  wait?: boolean;
  timeoutMs?: number;
  until?: HerdrAgentStatus;
}

export interface HerdrCommandResult {
  stdout: string;
  stderr: string;
  code: number;
}

export interface HerdrCommandRunner {
  run(
    args: readonly string[],
    options: { signal: AbortSignal | undefined; timeoutMs: number },
  ): Promise<HerdrCommandResult>;
}

interface HerdrAgent {
  agent: string;
  agent_session?: string | { value?: string; stale?: boolean };
  agent_status: HerdrAgentStatus;
  cwd: string;
  focused: boolean;
  foreground_cwd?: string;
  pane_id: string;
  tab_id: string;
  terminal_title?: string;
  terminal_title_stripped?: string;
  workspace_id: string;
}

interface HerdrWorkspace {
  label: string;
  workspace_id: string;
}

interface HerdrSnapshot {
  agents: HerdrAgent[];
  workspaces: HerdrWorkspace[];
}

export interface HerdrAgentReport extends Omit<HerdrAgent, "agent_session"> {
  workspace_label: string;
  session_id?: string;
  current: boolean;
  recent_output?: string;
  output_error?: string;
}

export interface HerdrSupervisorDetails {
  action: HerdrSupervisorAction;
  agents: HerdrAgentReport[];
  selectedPaneId?: string;
}

export interface HerdrSupervisorResult {
  text: string;
  details: HerdrSupervisorDetails;
}

function normalize(value: string): string {
  return value.trim().toLocaleLowerCase();
}

function clipTranscript(value: string): string {
  const cleaned = value.replace(/\r\n?/gu, "\n").trimEnd();
  if (cleaned.length <= MAX_TRANSCRIPT_CHARS) return cleaned;
  return `[earlier output omitted]\n${cleaned.slice(-MAX_TRANSCRIPT_CHARS)}`;
}

function indent(value: string, spaces = 4): string {
  const prefix = " ".repeat(spaces);
  return value.split("\n").map((line) => `${prefix}${line}`).join("\n");
}

function parseJson(stdout: string, command: string): unknown {
  try {
    return JSON.parse(stdout);
  } catch (cause) {
    throw new Error(`Herdr returned invalid JSON for ${command}: ${cause instanceof Error ? cause.message : String(cause)}`);
  }
}

function assertRecord(value: unknown, label: string): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`Herdr ${label} response has an unexpected shape`);
  }
  return value as Record<string, unknown>;
}

function parseSnapshot(stdout: string): HerdrSnapshot {
  const root = assertRecord(parseJson(stdout, "api snapshot"), "snapshot");
  const result = assertRecord(root.result, "snapshot result");
  const snapshot = assertRecord(result.snapshot, "snapshot payload");
  if (!Array.isArray(snapshot.agents) || !Array.isArray(snapshot.workspaces)) {
    throw new Error("Herdr snapshot is missing agents or workspaces");
  }
  return {
    agents: snapshot.agents as HerdrAgent[],
    workspaces: snapshot.workspaces as HerdrWorkspace[],
  };
}

function commandFailure(args: readonly string[], result: HerdrCommandResult): Error {
  const message = result.stderr.trim() || result.stdout.trim() || `exit ${result.code}`;
  return new Error(`herdr ${args.join(" ")} failed: ${message}`);
}

function validateInstruction(value: string | undefined): string {
  const instruction = value?.trim() ?? "";
  if (instruction === "") throw new Error("instruct requires a non-empty instruction");
  if (Array.from(instruction).length > MAX_INSTRUCTION_CHARS) {
    throw new Error(`instruction exceeds ${MAX_INSTRUCTION_CHARS} characters`);
  }
  assertSafeAgentHandoffText(instruction);
  return instruction;
}

function sessionIdFromAgent(agent: HerdrAgent): string | undefined {
  const session = typeof agent.agent_session === "string" ? { value: agent.agent_session, stale: false } : agent.agent_session;
  if (session?.stale === true || typeof session?.value !== "string") return undefined;
  const file = basename(session.value);
  const matched = /_([a-z0-9][a-z0-9-]{15,})\.jsonl$/iu.exec(file);
  return matched?.[1];
}

function formatTargets(agents: HerdrAgentReport[]): string {
  return agents
    .map((agent) => `${agent.workspace_label} (${agent.pane_id}, ${agent.agent_status}, ${agent.cwd})`)
    .join("; ");
}

export function resolveHerdrTarget(
  agents: HerdrAgentReport[],
  targetValue: string | undefined,
  options: { control?: boolean } = {},
): HerdrAgentReport {
  const target = targetValue?.trim() ?? "";
  if (target === "") throw new Error(`target is required. Live agents: ${formatTargets(agents)}`);
  const wanted = normalize(target);

  if (options.control === true) {
    const exact = agents.filter((agent) => normalize(agent.pane_id) === wanted || normalize(agent.workspace_id) === wanted);
    if (exact.length === 1) return exact[0]!;
    if (exact.length > 1) throw new Error(`target "${target}" is ambiguous: ${formatTargets(exact)}`);
    throw new Error(`control target "${target}" must be an exact pane ID or workspace ID. Live agents: ${formatTargets(agents)}`);
  }

  const keys = (agent: HerdrAgentReport): string[] => [
    agent.pane_id,
    agent.workspace_id,
    agent.workspace_label,
    agent.agent,
    agent.cwd,
    basename(agent.cwd),
    agent.foreground_cwd ?? "",
    agent.terminal_title ?? "",
    agent.terminal_title_stripped ?? "",
  ].filter((value) => value !== "").map(normalize);

  const exact = agents.filter((agent) => keys(agent).includes(wanted));
  if (exact.length === 1) return exact[0]!;
  if (exact.length > 1) throw new Error(`target "${target}" is ambiguous: ${formatTargets(exact)}`);

  const partial = agents.filter((agent) => keys(agent).some((key) => key.includes(wanted)));
  if (partial.length === 1) return partial[0]!;
  if (partial.length > 1) throw new Error(`target "${target}" is ambiguous: ${formatTargets(partial)}`);
  throw new Error(`target "${target}" was not found. Live agents: ${formatTargets(agents)}`);
}

function formatAgent(agent: HerdrAgentReport, includeOutput: boolean): string {
  const flags = [agent.current ? "current supervisor" : undefined, agent.focused ? "focused" : undefined]
    .filter((value): value is string => value !== undefined);
  const heading = `- ${agent.workspace_label} [${agent.pane_id}] — ${agent.agent_status}${flags.length === 0 ? "" : ` (${flags.join(", ")})`}`;
  const metadata = `  agent=${agent.agent} cwd=${agent.foreground_cwd ?? agent.cwd}`;
  if (!includeOutput) return `${heading}\n${metadata}`;
  if (agent.current && agent.recent_output === undefined && agent.output_error === undefined) {
    return `${heading}\n${metadata}\n  recent output: omitted for the current supervisor pane`;
  }
  if (agent.output_error !== undefined) {
    return `${heading}\n${metadata}\n  recent output unavailable: ${agent.output_error}`;
  }
  if (agent.recent_output === undefined || agent.recent_output === "") {
    return `${heading}\n${metadata}\n  recent output: (empty)`;
  }
  return `${heading}\n${metadata}\n  recent output:\n${indent(agent.recent_output, 4)}`;
}

export interface HerdrSupervisorOptions {
  authorizeContact?(input: { target: HerdrAgentReport; mode: AgentContactMode; authorizationRef?: string; instruction: string; controlAction?: HerdrSupervisorInput["controlAction"] }): Promise<void> | void;
}

export class HerdrSupervisor {
  private readonly runner: HerdrCommandRunner;
  private readonly currentPaneId: string | undefined;
  private readonly options: HerdrSupervisorOptions;

  constructor(runner: HerdrCommandRunner, currentPaneId: string | undefined, options: HerdrSupervisorOptions = {}) {
    this.runner = runner;
    this.currentPaneId = currentPaneId;
    this.options = options;
  }

  private async command(
    args: readonly string[],
    signal: AbortSignal | undefined,
    timeoutMs = 15_000,
  ): Promise<HerdrCommandResult> {
    const result = await this.runner.run(args, { signal, timeoutMs });
    if (result.code !== 0) throw commandFailure(args, result);
    return result;
  }

  private async snapshot(signal: AbortSignal | undefined): Promise<HerdrAgentReport[]> {
    const result = await this.command(["api", "snapshot"], signal);
    const snapshot = parseSnapshot(result.stdout);
    const labels = new Map(snapshot.workspaces.map((workspace) => [workspace.workspace_id, workspace.label]));
    return snapshot.agents.map((agent) => {
      const { agent_session: _session, ...publicAgent } = agent;
      const sessionId = sessionIdFromAgent(agent);
      return {
        ...publicAgent,
        workspace_label: labels.get(agent.workspace_id) ?? agent.workspace_id,
        current: agent.pane_id === this.currentPaneId,
        ...(sessionId === undefined ? {} : { session_id: sessionId }),
      };
    });
  }

  async list(signal?: AbortSignal): Promise<HerdrAgentReport[]> {
    return this.snapshot(signal);
  }

  private async addOutput(
    agents: HerdrAgentReport[],
    lines: number,
    signal: AbortSignal | undefined,
    includeCurrent: boolean,
  ): Promise<HerdrAgentReport[]> {
    return Promise.all(agents.map(async (agent) => {
      if (agent.current && !includeCurrent) return agent;
      try {
        const result = await this.command(
          ["agent", "read", agent.pane_id, "--source", "recent-unwrapped", "--lines", String(lines)],
          signal,
        );
        return { ...agent, recent_output: clipTranscript(result.stdout) };
      } catch (cause) {
        return { ...agent, output_error: cause instanceof Error ? cause.message : String(cause) };
      }
    }));
  }

  async execute(input: HerdrSupervisorInput, signal?: AbortSignal): Promise<HerdrSupervisorResult> {
    const includeOutput = input.includeOutput ?? true;
    const lines = Math.min(120, Math.max(5, input.lines ?? DEFAULT_REPORT_LINES));
    const agents = await this.snapshot(signal);

    if (input.action === "report") {
      const reports = includeOutput ? await this.addOutput(agents, lines, signal, false) : agents;
      return {
        text: `Herdr agent report (${reports.length} live)\n${reports.map((agent) => formatAgent(agent, includeOutput)).join("\n\n")}`,
        details: { action: input.action, agents: reports },
      };
    }

    const selected = resolveHerdrTarget(agents, input.target, { control: input.action === "instruct" });
    if (input.action === "inspect") {
      const [report] = includeOutput ? await this.addOutput([selected], lines, signal, true) : [selected];
      return {
        text: formatAgent(report!, includeOutput),
        details: { action: input.action, agents: [report!], selectedPaneId: selected.pane_id },
      };
    }

    if (selected.current) {
      throw new Error(`refusing to control the current supervisor pane ${selected.pane_id}`);
    }

    const timeoutMs = Math.min(600_000, Math.max(1_000, input.timeoutMs ?? DEFAULT_WAIT_TIMEOUT_MS));
    if (input.action === "instruct") {
      const instruction = validateInstruction(input.instruction);
      if (input.contactMode === undefined) throw new Error("instruct requires contactMode=information-only or authorized-execution");
      const authorizationRef = input.authorizationRef?.trim();
      if (input.contactMode === "authorized-execution" && (authorizationRef === undefined || authorizationRef === "")) {
        throw new Error("authorized-execution instruct requires Authorization Evidence");
      }
      if (input.contactMode === "authorized-execution" && this.options.authorizeContact === undefined) {
        throw new Error("Authorized execution contact authority is unavailable");
      }
      await this.options.authorizeContact?.({
        target: selected,
        mode: input.contactMode,
        ...(authorizationRef === undefined || authorizationRef === "" ? {} : { authorizationRef }),
        instruction,
        ...(input.controlAction === undefined ? {} : { controlAction: input.controlAction }),
      });
      const contactHeader = input.contactMode === "information-only"
        ? "[仅信息通知]"
        : `[授权执行 ref=${authorizationRef}]`;
      const args = ["agent", "prompt", selected.pane_id, `${contactHeader}\n${instruction}`];
      if (input.wait === true) {
        args.push("--wait");
        if (input.until !== undefined) args.push("--until", input.until);
        args.push("--timeout", String(timeoutMs));
      }
      await this.command(args, signal, input.wait === true ? timeoutMs + 5_000 : 15_000);
      const refreshed = resolveHerdrTarget(await this.snapshot(signal), selected.pane_id, { control: true });
      const [report] = input.wait === true && includeOutput
        ? await this.addOutput([refreshed], lines, signal, true)
        : [refreshed];
      return {
        text: `${input.wait === true ? "Instruction completed or settled" : "Instruction delivered"} for ${report!.workspace_label} [${report!.pane_id}].\n${formatAgent(report!, input.wait === true && includeOutput)}`,
        details: { action: input.action, agents: [report!], selectedPaneId: selected.pane_id },
      };
    }

    const args = ["agent", "wait", selected.pane_id];
    if (input.until !== undefined) args.push("--until", input.until);
    args.push("--timeout", String(timeoutMs));
    await this.command(args, signal, timeoutMs + 5_000);
    const refreshed = resolveHerdrTarget(await this.snapshot(signal), selected.pane_id, { control: true });
    const [report] = includeOutput ? await this.addOutput([refreshed], lines, signal, true) : [refreshed];
    return {
      text: `Wait condition reached for ${report!.workspace_label} [${report!.pane_id}].\n${formatAgent(report!, includeOutput)}`,
      details: { action: input.action, agents: [report!], selectedPaneId: selected.pane_id },
    };
  }
}

const HERDR_SUPERVISOR_PARAMETERS = Type.Object({
  action: StringEnum(["report", "inspect", "instruct", "wait"] as const, {
    description: "report all agents; inspect one; instruct one; or wait for one",
  }),
  target: Type.Optional(Type.String({
    description: "For instruct, an exact pane ID or workspace ID; inspect/wait may also use a unique label/name/cwd/title",
  })),
  instruction: Type.Optional(Type.String({ maxLength: MAX_INSTRUCTION_CHARS, description: "Bounded instruction summary for action=instruct; raw terminal/screens/transcripts are rejected" })),
  contactMode: Type.Optional(StringEnum(["information-only", "authorized-execution"] as const, { description: "Required for instruct: information notification or owner-authorized execution." })),
  authorizationRef: Type.Optional(Type.String({ description: "Authorization Evidence reference required for authorized-execution." })),
  controlAction: Type.Optional(StringEnum(["read-only-p0s-qa", "dispatch", "retry", "steer", "stop", "deploy"] as const, { description: "Structured control intent for authorized execution." })),
  includeOutput: Type.Optional(Type.Boolean({
    description: "Include recent terminal output (default true)",
  })),
  lines: Type.Optional(Type.Integer({ minimum: 5, maximum: 120, description: "Recent output lines (default 32)" })),
  wait: Type.Optional(Type.Boolean({
    description: "For instruct, wait until the target settles or reaches until (default false)",
  })),
  timeoutMs: Type.Optional(Type.Integer({ minimum: 1_000, maximum: 600_000 })),
  until: Type.Optional(StringEnum(["idle", "working", "blocked", "done", "unknown"] as const)),
});

export function herdrSupervisorAvailable(env: NodeJS.ProcessEnv = process.env): boolean {
  return env["HERDR_ENV"] === "1" && typeof env["HERDR_PANE_ID"] === "string" && env["HERDR_PANE_ID"] !== "";
}

export interface HerdrSupervisorRegistrationOptions {
  onInstructed?(input: { target: HerdrAgentReport; instruction: string; contactMode: AgentContactMode; authorizationRef?: string; controlAction?: HerdrSupervisorInput["controlAction"] }): void | Promise<void>;
  authorizeContact?(input: { target: HerdrAgentReport; mode: AgentContactMode; authorizationRef?: string; instruction: string; controlAction?: HerdrSupervisorInput["controlAction"] }): Promise<void> | void;
}

export function registerHerdrSupervisor(
  pi: ExtensionAPI,
  env: NodeJS.ProcessEnv = process.env,
  options: HerdrSupervisorRegistrationOptions = {},
): boolean {
  if (!herdrSupervisorAvailable(env)) return false;

  const supervisor = new HerdrSupervisor({
    async run(args, options) {
      const result = await pi.exec("herdr", [...args], {
        timeout: options.timeoutMs,
        ...(options.signal === undefined ? {} : { signal: options.signal }),
      });
      return {
        stdout: result.stdout,
        stderr: result.stderr,
        code: result.code,
      };
    },
  }, env["HERDR_PANE_ID"], { authorizeContact: options.authorizeContact });

  pi.registerTool({
    name: "herdr_supervisor",
    label: "Herdr Supervisor",
    description:
      "Inspect and control coding agents in the current Herdr session. " +
      "Use report for every live agent and recent activity, inspect for one target, " +
      "instruct to send a bounded prompt to an exact pane/workspace, or wait for a lifecycle state. Output is capped per agent.",
    promptSnippet: "Report live Herdr agent activity and send instructions to a selected agent",
    promptGuidelines: [
      "Use herdr_supervisor when the user asks about Herdr agents, their progress or blockers, or asks to direct one of them.",
      "Use herdr_supervisor action=report before summarizing the current situation; instruct accepts only the exact pane ID or workspace ID from that fresh report.",
      "Use herdr_supervisor action=instruct with wait=false unless the user explicitly wants the target's completed response now.",
      "Every instruct must set contactMode. Use information-only for notifications and authorized-execution only with an explicit authorizationRef.",
    ],
    parameters: HERDR_SUPERVISOR_PARAMETERS,
    async execute(_toolCallId, params, signal) {
      const result = await supervisor.execute(params, signal);
      if (params.action === "instruct" && result.details.agents[0] !== undefined) {
        await Promise.resolve(options.onInstructed?.({
          target: result.details.agents[0],
          instruction: params.instruction!.trim(),
          contactMode: params.contactMode!,
          ...(params.authorizationRef === undefined ? {} : { authorizationRef: params.authorizationRef }),
          ...(params.controlAction === undefined ? {} : { controlAction: params.controlAction }),
        })).catch(() => undefined);
      }
      return {
        content: [{ type: "text", text: result.text }],
        details: result.details,
      };
    },
  });
  return true;
}
