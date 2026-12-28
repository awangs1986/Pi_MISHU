import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import type { MishuAgentSnapshot } from "./continuity.ts";

export interface MishuRecoverySnapshotV1 {
  version: 1;
  snapshotId: string;
  capturedAt: string;
  agents: MishuAgentSnapshot[];
}

export interface HerdrRecoveryAdapter {
  listAgents(): Promise<MishuAgentSnapshot[]>;
  createWorkspace(input: { cwd: string; label: string }): Promise<{ workspaceId: string; paneId: string }>;
  startPi(input: { paneId: string; cwd: string; sessionFile: string }): Promise<void>;
}

export type RecoveryOutcome = "already-live" | "planned" | "restored" | "failed" | "orphaned";

export interface RecoveryItemReport {
  workspaceId: string;
  workspaceLabel: string;
  originalPaneId: string;
  restoredPaneId?: string;
  outcome: RecoveryOutcome;
  detail: string;
}

export interface RecoveryReport {
  snapshotId: string;
  restoredAt: string;
  dryRun: boolean;
  complete: boolean;
  items: RecoveryItemReport[];
}

export interface AgentRecoveryManagerOptions {
  stateDir?: string;
  now?: () => Date;
}

async function atomicJson(path: string, value: unknown): Promise<void> {
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  const temporary = `${path}.${process.pid}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
    await rename(temporary, path);
  } catch (error) {
    await rm(temporary, { force: true }).catch(() => undefined);
    throw error;
  }
}

function compactTimestamp(date: Date): string {
  return date.toISOString().replace(/[-:.]/gu, "");
}

function isSameAgent(expected: MishuAgentSnapshot, live: MishuAgentSnapshot): boolean {
  if (expected.sessionFile !== undefined && live.sessionFile === expected.sessionFile) return true;
  if (expected.sessionId !== undefined && live.sessionId === expected.sessionId) return true;
  return expected.workspaceLabel === live.workspaceLabel
    && expected.cwd === live.cwd
    && expected.agent === live.agent;
}

export class AgentRecoveryManager {
  readonly stateDir: string;
  private readonly adapter: HerdrRecoveryAdapter;
  private readonly now: () => Date;

  constructor(adapter: HerdrRecoveryAdapter, options: AgentRecoveryManagerOptions = {}) {
    this.adapter = adapter;
    this.stateDir = options.stateDir ?? join(homedir(), ".local", "state", "mishu");
    this.now = options.now ?? (() => new Date());
  }

  async capture(): Promise<MishuRecoverySnapshotV1> {
    const capturedAt = this.now().toISOString();
    const snapshot: MishuRecoverySnapshotV1 = {
      version: 1,
      snapshotId: `mishu-recovery:${compactTimestamp(new Date(capturedAt))}`,
      capturedAt,
      agents: (await this.adapter.listAgents()).map((agent) => ({ ...agent })),
    };
    const recoveryDir = join(this.stateDir, "recovery");
    await atomicJson(join(recoveryDir, "snapshots", `${snapshot.snapshotId.replaceAll(":", "-")}.json`), snapshot);
    await atomicJson(join(recoveryDir, "latest.json"), snapshot);
    return snapshot;
  }

  async inspectLatest(): Promise<MishuRecoverySnapshotV1 | undefined> {
    try {
      const parsed = JSON.parse(await readFile(join(this.stateDir, "recovery", "latest.json"), "utf8")) as MishuRecoverySnapshotV1;
      return parsed.version === 1 && Array.isArray(parsed.agents) ? parsed : undefined;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
      throw error;
    }
  }

  async restoreLatest(options: { dryRun?: boolean } = {}): Promise<RecoveryReport> {
    const snapshot = await this.inspectLatest();
    if (snapshot === undefined) throw new Error("No Mishu recovery snapshot is available");
    const dryRun = options.dryRun ?? false;
    const live = await this.adapter.listAgents();
    const items: RecoveryItemReport[] = [];

    for (const expected of snapshot.agents) {
      const existing = live.find((candidate) => isSameAgent(expected, candidate));
      if (existing !== undefined) {
        items.push({
          workspaceId: expected.workspaceId,
          workspaceLabel: expected.workspaceLabel,
          originalPaneId: expected.paneId,
          restoredPaneId: existing.paneId,
          outcome: "already-live",
          detail: `Live in ${existing.paneId}`,
        });
        continue;
      }
      if (expected.agent !== "pi" || expected.sessionFile === undefined) {
        items.push({
          workspaceId: expected.workspaceId,
          workspaceLabel: expected.workspaceLabel,
          originalPaneId: expected.paneId,
          outcome: "orphaned",
          detail: expected.agent !== "pi" ? `Unsupported agent kind: ${expected.agent}` : "Pi session file is unavailable",
        });
        continue;
      }
      if (dryRun) {
        items.push({
          workspaceId: expected.workspaceId,
          workspaceLabel: expected.workspaceLabel,
          originalPaneId: expected.paneId,
          outcome: "planned",
          detail: `Would restore ${expected.sessionFile}`,
        });
        continue;
      }
      try {
        const workspace = await this.adapter.createWorkspace({ cwd: expected.cwd, label: expected.workspaceLabel });
        await this.adapter.startPi({ paneId: workspace.paneId, cwd: expected.cwd, sessionFile: expected.sessionFile });
        live.push({ ...expected, workspaceId: workspace.workspaceId, paneId: workspace.paneId });
        items.push({
          workspaceId: expected.workspaceId,
          workspaceLabel: expected.workspaceLabel,
          originalPaneId: expected.paneId,
          restoredPaneId: workspace.paneId,
          outcome: "restored",
          detail: `Restored Pi session in ${workspace.paneId}`,
        });
      } catch (error) {
        items.push({
          workspaceId: expected.workspaceId,
          workspaceLabel: expected.workspaceLabel,
          originalPaneId: expected.paneId,
          outcome: "failed",
          detail: error instanceof Error ? error.message : String(error),
        });
      }
    }

    return {
      snapshotId: snapshot.snapshotId,
      restoredAt: this.now().toISOString(),
      dryRun,
      complete: items.every((item) => item.outcome === "already-live" || item.outcome === "restored" || item.outcome === "planned"),
      items,
    };
  }
}
