import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { AgentRecoveryManager, type HerdrRecoveryAdapter } from "../src/recovery.ts";
import type { MishuAgentSnapshot } from "../src/continuity.ts";

function agent(overrides: Partial<MishuAgentSnapshot>): MishuAgentSnapshot {
  return {
    workspaceId: "wA",
    workspaceLabel: "mishu",
    paneId: "wA:p1",
    agent: "pi",
    cwd: "/home/example/mishu",
    status: "idle",
    observedAt: "2026-08-27T11:00:00.000Z",
    ...overrides,
  };
}

test("a recovery snapshot restores missing Pi agents through Herdr and leaves live agents alone", async () => {
  const stateDir = await mkdtemp(join(tmpdir(), "mishu-recovery-"));
  try {
    let live: MishuAgentSnapshot[] = [agent({
      workspaceId: "wA",
      workspaceLabel: "mishu",
      paneId: "wA:p1",
      sessionFile: "/sessions/mishu.jsonl",
    }), agent({
      workspaceId: "wB",
      workspaceLabel: "秘书改进",
      paneId: "wB:p1",
      cwd: "/home/example/mishu",
      status: "working",
      sessionFile: "/sessions/improve.jsonl",
    })];
    const created: Array<{ cwd: string; label: string }> = [];
    const started: Array<{ paneId: string; sessionFile: string }> = [];
    const adapter: HerdrRecoveryAdapter = {
      async listAgents() { return structuredClone(live); },
      async createWorkspace(input) {
        created.push(input);
        return { workspaceId: "wB2", paneId: "wB2:p1" };
      },
      async startPi(input) {
        started.push({ paneId: input.paneId, sessionFile: input.sessionFile });
        live = [...live, agent({
          workspaceId: "wB2",
          workspaceLabel: "秘书改进",
          paneId: input.paneId,
          sessionFile: input.sessionFile,
        })];
      },
    };
    const manager = new AgentRecoveryManager(adapter, {
      stateDir,
      now: () => new Date("2026-08-27T11:00:00.000Z"),
    });

    const snapshot = await manager.capture();
    assert.equal(snapshot.agents.length, 2);

    live = [live[0]!];
    const restored = await manager.restoreLatest();
    assert.deepEqual(created, [{ cwd: "/home/example/mishu", label: "秘书改进" }]);
    assert.deepEqual(started, [{ paneId: "wB2:p1", sessionFile: "/sessions/improve.jsonl" }]);
    assert.equal(restored.items.find((item) => item.workspaceLabel === "mishu")?.outcome, "already-live");
    assert.equal(restored.items.find((item) => item.workspaceLabel === "秘书改进")?.outcome, "restored");
    assert.equal(restored.complete, true);

    const repeated = await manager.restoreLatest();
    assert.equal(repeated.items.find((item) => item.workspaceLabel === "秘书改进")?.outcome, "already-live");
    assert.equal(created.length, 1, "restore must be idempotent");
  } finally {
    await rm(stateDir, { recursive: true, force: true });
  }
});
