import { basename } from "node:path";
import type { MishuAgentRuntimeStatus, MishuAgentSnapshot } from "./continuity.ts";
import type { HerdrRecoveryAdapter } from "./recovery.ts";

export interface HerdrRecoveryCommandResult {
  stdout: string;
  stderr: string;
  code: number;
}

export interface HerdrRecoveryCommandRunner {
  run(args: readonly string[]): Promise<HerdrRecoveryCommandResult>;
}

export interface HerdrCliRecoveryAdapterOptions {
  now?: () => Date;
}

function object(value: unknown, label: string): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) throw new Error(`Herdr ${label} has an unexpected shape`);
  return value as Record<string, unknown>;
}

function json(stdout: string, label: string): Record<string, unknown> {
  try { return object(JSON.parse(stdout), label); }
  catch (error) { throw new Error(`Herdr returned invalid JSON for ${label}: ${error instanceof Error ? error.message : String(error)}`); }
}

function string(value: unknown): string | undefined {
  return typeof value === "string" && value !== "" ? value : undefined;
}

function status(value: unknown): MishuAgentRuntimeStatus {
  return value === "idle" || value === "working" || value === "blocked" || value === "done" ? value : "unknown";
}

function sessionIdFromPath(path: string | undefined): string | undefined {
  if (path === undefined) return undefined;
  return basename(path).match(/_([^_]+)\.jsonl$/u)?.[1];
}

function commandError(args: readonly string[], result: HerdrRecoveryCommandResult): Error {
  return new Error(`herdr ${args.join(" ")} failed: ${result.stderr.trim() || result.stdout.trim() || `exit ${result.code}`}`);
}

export class HerdrCliRecoveryAdapter implements HerdrRecoveryAdapter {
  private readonly runner: HerdrRecoveryCommandRunner;
  private readonly now: () => Date;

  constructor(runner: HerdrRecoveryCommandRunner, options: HerdrCliRecoveryAdapterOptions = {}) {
    this.runner = runner;
    this.now = options.now ?? (() => new Date());
  }

  private async command(args: readonly string[]): Promise<HerdrRecoveryCommandResult> {
    const result = await this.runner.run(args);
    if (result.code !== 0) throw commandError(args, result);
    return result;
  }

  async listAgents(): Promise<MishuAgentSnapshot[]> {
    const root = json((await this.command(["api", "snapshot"])).stdout, "api snapshot");
    const result = object(root.result, "snapshot result");
    const snapshot = object(result.snapshot, "snapshot payload");
    if (!Array.isArray(snapshot.agents) || !Array.isArray(snapshot.workspaces)) throw new Error("Herdr snapshot is missing agents or workspaces");
    const labels = new Map(snapshot.workspaces.map((raw) => {
      const workspace = object(raw, "workspace");
      return [string(workspace.workspace_id) ?? "", string(workspace.label) ?? string(workspace.workspace_id) ?? "unknown"];
    }));
    const observedAt = this.now().toISOString();
    return snapshot.agents.map((raw): MishuAgentSnapshot => {
      const agent = object(raw, "agent");
      const agentSession = agent.agent_session === undefined ? undefined : object(agent.agent_session, "agent session");
      const sessionFile = agentSession?.kind === "path" ? string(agentSession.value) : undefined;
      const workspaceId = string(agent.workspace_id) ?? "unknown";
      return {
        workspaceId,
        workspaceLabel: labels.get(workspaceId) ?? workspaceId,
        paneId: string(agent.pane_id) ?? "unknown",
        agent: string(agent.agent) ?? "unknown",
        cwd: string(agent.foreground_cwd) ?? string(agent.cwd) ?? "",
        status: status(agent.agent_status),
        ...(sessionFile === undefined ? {} : { sessionFile }),
        ...(sessionIdFromPath(sessionFile) === undefined ? {} : { sessionId: sessionIdFromPath(sessionFile) }),
        observedAt,
        ...(typeof agent.revision === "number" ? { revision: agent.revision } : {}),
        ...(typeof agent.state_change_seq === "number" ? { stateChangeSeq: agent.state_change_seq } : {}),
      };
    });
  }

  async createWorkspace(input: { cwd: string; label: string }): Promise<{ workspaceId: string; paneId: string }> {
    const args = ["workspace", "create", "--cwd", input.cwd, "--label", input.label, "--no-focus"];
    const root = json((await this.command(args)).stdout, "workspace create");
    const result = object(root.result, "workspace create result");
    const workspace = result.workspace === undefined ? result : object(result.workspace, "created workspace");
    const panePayload = result.root_pane ?? result.pane;
    const pane = panePayload === undefined ? result : object(panePayload, "created pane");
    const workspaceId = string(workspace.workspace_id) ?? string(result.workspace_id);
    const paneId = string(pane.pane_id) ?? string(result.pane_id);
    if (workspaceId === undefined || paneId === undefined) throw new Error("Herdr workspace create did not return workspace_id and pane_id");
    return { workspaceId, paneId };
  }

  async startPi(input: { paneId: string; cwd: string; sessionFile: string }): Promise<void> {
    await this.command(["agent", "start", "pi", "--kind", "pi", "--pane", input.paneId, "--", "--session", input.sessionFile]);
  }
}
