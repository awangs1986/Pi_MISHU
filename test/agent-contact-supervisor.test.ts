import assert from "node:assert/strict";
import test from "node:test";
import { HerdrSupervisor, type HerdrCommandRunner } from "../src/herdr-supervisor.ts";

function runner(): HerdrCommandRunner & { prompts: string[][] } {
  const prompts: string[][] = [];
  return {
    prompts,
    async run(args) {
      if (args[0] === "api") return {
        stdout: JSON.stringify({ result: { snapshot: {
          agents: [{ agent: "pi", agent_status: "idle", cwd: "/home/example", focused: false, pane_id: "wK:p2", tab_id: "t1", workspace_id: "wK", agent_session: { value: "/tmp/2026-08-30T00-00-00_session-advisor-1234.jsonl", stale: false } }],
          workspaces: [{ label: "公司顾问", workspace_id: "wK" }],
        } } }), stderr: "", code: 0,
      };
      if (args[0] === "agent" && args[1] === "prompt") { prompts.push([...args]); return { stdout: "", stderr: "", code: 0 }; }
      return { stdout: "", stderr: "", code: 0 };
    },
  };
}

test("Herdr instructions require an explicit information-only or authorized-execution contact mode", async () => {
  const transport = runner();
  let observedSession: string | undefined;
  const supervisor = new HerdrSupervisor(transport, "wA:p1", {
    authorizeContact: ({ target }) => { observedSession = target.session_id; },
  });

  await assert.rejects(supervisor.execute({ action: "instruct", target: "wK", instruction: "Review this" }), /contactMode/u);
  assert.equal(transport.prompts.length, 0);

  await supervisor.execute({ action: "instruct", target: "wK", instruction: "Review this", contactMode: "information-only" });
  assert.match(transport.prompts[0]?.at(-1) ?? "", /^\[仅信息通知\]/u);
  assert.equal(observedSession, "session-advisor-1234");
});

test("Herdr instruct cannot bypass Agent Handoff raw-screen protections", async () => {
  const transport = runner();
  const supervisor = new HerdrSupervisor(transport, "wA:p1");
  await assert.rejects(supervisor.execute({
    action: "instruct",
    target: "wK:p2",
    instruction: Array.from({ length: 65 }, (_, index) => `terminal line ${index}`).join("\n"),
    contactMode: "information-only",
  }), /screen|terminal|raw log/u);
  assert.equal(transport.prompts.length, 0);
});

test("authorized execution fails closed when no contact authority is configured", async () => {
  const transport = runner();
  const supervisor = new HerdrSupervisor(transport, "wA:p1");

  await assert.rejects(supervisor.execute({
    action: "instruct",
    target: "wK:p2",
    instruction: "Perform the approved action",
    contactMode: "authorized-execution",
    authorizationRef: "owner-turn-42",
  }), /contact authority is unavailable/u);
  assert.equal(transport.prompts.length, 0);
});

test("a stale target identity is rejected locally before Herdr receives the prompt", async () => {
  const transport = runner();
  const supervisor = new HerdrSupervisor(transport, "wA:p1", {
    authorizeContact: async () => { throw new Error("target Session epoch is stale"); },
  });

  await assert.rejects(supervisor.execute({
    action: "instruct",
    target: "wK",
    instruction: "Review this",
    contactMode: "authorized-execution",
    authorizationRef: "owner-turn-42",
  }), /target Session epoch is stale/u);
  assert.equal(transport.prompts.length, 0);
});
