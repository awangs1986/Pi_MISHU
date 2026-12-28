import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  AgentContactAuthority,
  type AgentContactIdentityDirectory,
} from "../src/agent-contact-envelope.ts";
import type { HerdrAgentRuntimeIdentity } from "../src/herdr-agent-identity.ts";
import {
  HerdrSupervisor,
  resolveHerdrTarget,
  type HerdrAgentReport,
  type HerdrCommandRunner,
} from "../src/herdr-supervisor.ts";

function identity(overrides: Partial<HerdrAgentRuntimeIdentity> = {}): HerdrAgentRuntimeIdentity {
  return {
    version: 1,
    role: "gt7website",
    workspaceId: "w7",
    paneId: "w7:p1",
    sessionId: "target-session",
    pid: 202,
    bindingId: "target-binding",
    epoch: 4,
    boundAt: "2026-08-30T00:00:00.000Z",
    ...overrides,
  };
}

const sender = identity({
  role: "primary-secretary",
  workspaceId: "wA",
  paneId: "wA:p1",
  sessionId: "sender-session",
  pid: 101,
  bindingId: "sender-binding",
  epoch: 3,
});

function report(overrides: Partial<HerdrAgentReport>): HerdrAgentReport {
  return {
    agent: "pi",
    agent_status: "idle",
    cwd: "/work/gt7website",
    focused: false,
    pane_id: "w7:p1",
    tab_id: "w7:t1",
    workspace_id: "w7",
    workspace_label: "gt7website",
    current: false,
    ...overrides,
  };
}

test("control targets accept only an exact pane ID or exact workspace ID", () => {
  const agents = [
    report({ pane_id: "w7:p1", workspace_id: "w7", workspace_label: "gt7website", cwd: "/work/gt7website" }),
    report({ pane_id: "wV:p1", workspace_id: "wV", workspace_label: "PICODE改进", cwd: "/work/picode-improvement" }),
  ];

  assert.equal(resolveHerdrTarget(agents, "w7:p1", { control: true }).pane_id, "w7:p1");
  assert.equal(resolveHerdrTarget(agents, "w7", { control: true }).pane_id, "w7:p1");
  assert.throws(() => resolveHerdrTarget(agents, "gt7", { control: true }), /exact pane ID or workspace ID/u);
  assert.throws(() => resolveHerdrTarget(agents, "/work/gt7website", { control: true }), /exact pane ID or workspace ID/u);
});

test("authorized execution stays in Dispatch Quarantine before Herdr receives a prompt", async () => {
  const prompts: string[][] = [];
  const runner: HerdrCommandRunner = {
    async run(args) {
      if (args[0] === "api") return {
        stdout: JSON.stringify({ result: { snapshot: {
          agents: [{ agent: "pi", agent_status: "idle", cwd: "/work/gt7website", focused: false, pane_id: "w7:p1", tab_id: "w7:t1", workspace_id: "w7" }],
          workspaces: [{ label: "gt7website", workspace_id: "w7" }],
        } } }), stderr: "", code: 0,
      };
      if (args[0] === "agent" && args[1] === "prompt") prompts.push([...args]);
      return { stdout: "", stderr: "", code: 0 };
    },
  };
  const supervisor = new HerdrSupervisor(runner, "wA:p1", {
    authorizeContact: async () => { throw new Error("Dispatch Quarantine blocks authorized execution"); },
  });

  await assert.rejects(supervisor.execute({
    action: "instruct",
    target: "w7:p1",
    instruction: "Implement the approved change",
    contactMode: "authorized-execution",
    authorizationRef: "owner-turn-42",
  }), /Dispatch Quarantine/u);
  assert.equal(prompts.length, 0);
});

test("Target Attestation binds Role, Location, Session, Epoch, canonical Project Scope, and scoped authorization", async () => {
  const stateDir = await mkdtemp(join(tmpdir(), "mishu-p0s-contact-"));
  const project = join(stateDir, "project");
  const nested = join(project, "src");
  const alias = join(stateDir, "project-alias");
  await mkdir(nested, { recursive: true });
  await writeFile(join(project, ".git"), "gitdir: fixture\n", "utf8");
  await symlink(project, alias);
  const canonical = await realpath(project);
  const target = identity({ projectScope: canonical });
  const directory: AgentContactIdentityDirectory = {
    verify: async (candidate) => candidate.bindingId === sender.bindingId || candidate.bindingId === target.bindingId,
    resolve: async (workspaceId, paneId) => workspaceId === target.workspaceId && paneId === target.paneId ? target : undefined,
  };
  const authority = new AgentContactAuthority(directory, {
    dispatchReleased: true,
    authorizationVerifier: { verify: async (raw, parsed) => raw === JSON.stringify(parsed) },
  });

  try {
    const envelope = await authority.create(sender, {
      role: "gt7website",
      workspaceId: "w7",
      paneId: "w7:p1",
      projectScope: alias,
      observedCwd: nested,
      observedSessionId: target.sessionId,
    }, "authorized-execution", JSON.stringify({
      version: 1,
      ownerRef: "owner-turn-42",
      targetRole: "gt7website",
      workspaceId: "w7",
      paneId: "w7:p1",
      sessionId: target.sessionId,
      bindingId: target.bindingId,
      bindingEpoch: target.epoch,
      projectScope: canonical,
      action: "Implement the approved change",
    }), "Implement the approved change");

    assert.equal(envelope.target.projectScope, canonical);
    assert.equal(await authority.verify(envelope, target, nested), true);
    assert.equal(await authority.verify(envelope, { ...target, epoch: target.epoch + 1 }, nested), false);
    assert.equal(await authority.verify(envelope, target, stateDir), false);

    await assert.rejects(authority.create(sender, {
      role: "gt7website",
      workspaceId: "w7",
      paneId: "w7:p1",
      projectScope: canonical,
      observedCwd: nested,
      observedSessionId: "stale-session",
    }, "authorized-execution", envelope.authorizationRef, "Implement the approved change"), /Pi Session/u);

    await assert.rejects(authority.create(sender, {
      role: "picode-improvement",
      workspaceId: "w7",
      paneId: "w7:p1",
      projectScope: canonical,
      observedCwd: nested,
      observedSessionId: target.sessionId,
    }, "authorized-execution", envelope.authorizationRef, "Implement the approved change"), /Role/u);

    await assert.rejects(authority.create(sender, {
      role: "gt7website",
      workspaceId: "w7",
      paneId: "w7:p1",
      projectScope: canonical,
      observedCwd: nested,
      observedSessionId: target.sessionId,
    }, "authorized-execution", JSON.stringify({
      version: 1,
      ownerRef: "owner-turn-42",
      targetRole: "gt7website",
      workspaceId: "w7",
      paneId: "w7:p1",
      sessionId: target.sessionId,
      bindingId: target.bindingId,
      bindingEpoch: target.epoch,
      projectScope: stateDir,
      action: "Implement the approved change",
    }), "Implement the approved change"), /Project Scope/u);
  } finally {
    await rm(stateDir, { recursive: true, force: true });
  }
});
