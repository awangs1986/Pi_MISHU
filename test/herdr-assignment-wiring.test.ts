import assert from "node:assert/strict";
import test from "node:test";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { registerHerdrSupervisor, type HerdrAgentReport } from "../src/herdr-supervisor.ts";

class FakePi {
  tool: { execute(...args: unknown[]): Promise<unknown> } | undefined;
  status: "idle" | "working" = "idle";

  registerTool(tool: { execute(...args: unknown[]): Promise<unknown> }): void { this.tool = tool; }
  async exec(_command: string, args: string[]): Promise<{ stdout: string; stderr: string; code: number }> {
    if (args[0] === "agent" && args[1] === "prompt") {
      this.status = "working";
      return { stdout: "", stderr: "", code: 0 };
    }
    if (args[0] === "api" && args[1] === "snapshot") {
      return {
        stdout: JSON.stringify({ result: { snapshot: {
          agents: [{
            agent: "pi", agent_status: this.status, cwd: "/work/gt7website", focused: false,
            pane_id: "w7:p1", tab_id: "w7:t1", workspace_id: "w7",
          }],
          workspaces: [{ workspace_id: "w7", label: "gt7website" }],
        } } }),
        stderr: "",
        code: 0,
      };
    }
    return { stdout: "", stderr: "", code: 0 };
  }
}

test("successful Herdr instructions register the selected long-lived agent task", async () => {
  const pi = new FakePi();
  const assignments: Array<{ target: HerdrAgentReport; instruction: string; contactMode: "information-only" | "authorized-execution"; authorizationRef?: string }> = [];
  assert.equal(registerHerdrSupervisor(pi as unknown as ExtensionAPI, {
    HERDR_ENV: "1",
    HERDR_PANE_ID: "wA:p1",
  }, {
    authorizeContact: async () => undefined,
    onInstructed(input) { assignments.push(input); },
  }), true);

  await pi.tool?.execute("call-1", {
    action: "instruct",
    target: "w7:p1",
    instruction: "Prepare the latest production package",
    contactMode: "authorized-execution",
    authorizationRef: "owner-turn-42",
    wait: false,
  }, undefined);

  assert.equal(assignments.length, 1);
  assert.equal(assignments[0]?.target.pane_id, "w7:p1");
  assert.equal(assignments[0]?.target.agent_status, "working");
  assert.equal(assignments[0]?.instruction, "Prepare the latest production package");
  assert.equal(assignments[0]?.contactMode, "authorized-execution");
});
