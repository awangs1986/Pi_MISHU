import assert from "node:assert/strict";
import test from "node:test";
import { HerdrCliRecoveryAdapter, type HerdrRecoveryCommandRunner } from "../src/herdr-recovery-adapter.ts";

test("the recovery adapter reads Pi session identities and restores them using Herdr commands", async () => {
  const calls: string[][] = [];
  const runner: HerdrRecoveryCommandRunner = {
    async run(args) {
      calls.push([...args]);
      if (args[0] === "api") {
        return {
          code: 0,
          stderr: "",
          stdout: JSON.stringify({ result: { snapshot: {
            workspaces: [{ workspace_id: "wB", label: "秘书改进" }],
            agents: [{
              agent: "pi",
              agent_session: { kind: "path", value: "/sessions/2026-08-27T00-00-00Z_01a03abc.jsonl" },
              agent_status: "working",
              cwd: "/home/example/mishu",
              foreground_cwd: "/home/example/mishu",
              pane_id: "wB:p1",
              workspace_id: "wB",
              revision: 7,
              state_change_seq: 12,
            }],
          } } }),
        };
      }
      if (args[0] === "workspace") {
        return {
          code: 0,
          stderr: "",
          stdout: JSON.stringify({ result: { type: "workspace_created", workspace: { workspace_id: "wZ" }, root_pane: { pane_id: "wZ:p1" } } }),
        };
      }
      return { code: 0, stderr: "", stdout: "ready" };
    },
  };
  const adapter = new HerdrCliRecoveryAdapter(runner, { now: () => new Date("2026-08-27T12:00:00.000Z") });

  const agents = await adapter.listAgents();
  assert.deepEqual(agents, [{
    workspaceId: "wB",
    workspaceLabel: "秘书改进",
    paneId: "wB:p1",
    agent: "pi",
    cwd: "/home/example/mishu",
    status: "working",
    sessionId: "01a03abc",
    sessionFile: "/sessions/2026-08-27T00-00-00Z_01a03abc.jsonl",
    observedAt: "2026-08-27T12:00:00.000Z",
    revision: 7,
    stateChangeSeq: 12,
  }]);

  const workspace = await adapter.createWorkspace({ cwd: "/home/example/mishu", label: "秘书改进" });
  assert.deepEqual(workspace, { workspaceId: "wZ", paneId: "wZ:p1" });
  await adapter.startPi({ paneId: "wZ:p1", cwd: "/home/example/mishu", sessionFile: "/sessions/improve.jsonl" });
  assert.deepEqual(calls[1], ["workspace", "create", "--cwd", "/home/example/mishu", "--label", "秘书改进", "--no-focus"]);
  assert.deepEqual(calls[2], ["agent", "start", "pi", "--kind", "pi", "--pane", "wZ:p1", "--", "--session", "/sessions/improve.jsonl"]);
});
