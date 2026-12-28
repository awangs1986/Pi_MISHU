import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { ContinuityManager } from "../src/continuity.ts";
import { MishuContinuityCoordinator } from "../src/continuity-integration.ts";
import { FileAgentMessageBus, FileHandoffArtifactStore, type HandoffArtifactReference } from "../src/message-bus.ts";
import { AgentRecoveryManager } from "../src/recovery.ts";

test("Pi commands create handoffs, recovery snapshots, and durable Herdr text messages without waking a model", async () => {
  const stateDir = await mkdtemp(join(tmpdir(), "mishu-continuity-integration-"));
  try {
    const agents = [{
      workspaceId: "wB", workspaceLabel: "秘书改进", paneId: "wB:p1", agent: "pi",
      cwd: "/home/example/mishu", status: "working" as const,
      sessionId: "session-b", sessionFile: "/sessions/b.jsonl", observedAt: "2026-08-27T14:00:00.000Z",
    }];
    const recovery = new AgentRecoveryManager({
      async listAgents() { return agents; },
      async createWorkspace() { throw new Error("not used"); },
      async startPi() { throw new Error("not used"); },
    }, { stateDir, now: () => new Date("2026-08-27T14:00:00.000Z") });
    const coordinator = new MishuContinuityCoordinator({
      continuity: new ContinuityManager({ stateDir, now: () => new Date("2026-08-27T14:00:00.000Z") }),
      recovery,
      messages: new FileAgentMessageBus({ stateDir, now: () => new Date("2026-08-27T14:00:00.000Z"), id: () => "msg-command" }),
      artifacts: new FileHandoffArtifactStore({ stateDir, now: () => new Date("2026-08-27T14:00:00.000Z"), id: () => "artifact-command" }),
      paneId: "wB:p1",
      periodic: false,
    });
    const ctx = {
      cwd: "/home/example/mishu",
      sessionManager: {
        getSessionId: () => "session-b",
        getSessionFile: () => "/sessions/b.jsonl",
        getBranch: () => [{ type: "message", message: { role: "user", content: "Develop P2-P4" } }],
      },
    };
    const dispose = await coordinator.install(ctx);

    const handoffText = await coordinator.command("handoff Finish continuity", ctx);
    assert.match(handoffText ?? "", /Handoff written/u);
    const latest = await coordinator.command("recovery status", ctx);
    assert.match(latest ?? "", /wB:p1/u);
    const markdown = await readFile((await coordinator.latestHandoff())!.path, "utf8");
    assert.match(markdown, /Finish continuity/u);

    const stored = await coordinator.message({
      action: "artifact-store",
      projectScope: stateDir,
      content: "build passed\ntoken=very-secret-value\n",
      sourceCreatedAt: "2026-08-27T13:59:00.000Z",
      suggestedOffset: 0,
      suggestedLength: 12,
    });
    const artifact = stored.details as HandoffArtifactReference;
    assert.match(stored.content[0]!.text, /artifact-command/u);
    const excerpt = await coordinator.message({ action: "artifact-read", artifact, offset: 0, length: 12 });
    assert.equal(excerpt.content[0]!.text, "build passed");

    const sent = await coordinator.message({
      action: "send",
      recipient: "wA:p1",
      handoff: {
        summary: "P4 text ready",
        confirmedFacts: ["The P4 summary is complete"],
        status: "ready",
        requestedAction: "Review the summary",
        contactMode: "information-only",
        artifacts: [artifact],
      },
    });
    assert.match(sent.content[0]!.text, /msg-command/u);
    const inbox = await coordinator.message({ action: "inbox", recipient: "wA:p1" });
    assert.match(inbox.content[0]!.text, /P4 text ready/u);
    assert.doesNotMatch(inbox.content[0]!.text, /The P4 summary is complete/u, "inbox must return summary-first metadata, not the complete handoff body");
    const inspected = await coordinator.message({ action: "inspect", messageId: "msg-command" });
    assert.match(inspected.content[0]!.text, /The P4 summary is complete/u);

    await dispose?.();
  } finally {
    await rm(stateDir, { recursive: true, force: true });
  }
});
