import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { ContinuityManager } from "../src/continuity.ts";

test("a handoff preserves the resumable Pi and Herdr context without persisting secrets", async () => {
  const stateDir = await mkdtemp(join(tmpdir(), "mishu-continuity-"));
  try {
    const manager = new ContinuityManager({
      stateDir,
      now: () => new Date("2026-08-27T10:00:00.000Z"),
    });

    const result = await manager.createHandoff({
      cwd: "/home/example/mishu",
      sessionId: "01a03-session",
      sessionFile: "/home/example/.pi/agent/sessions/mishu.jsonl",
      taskSummary: "Implement P2-P4; API_TOKEN=super-secret",
      decisions: ["Use Herdr + Pi only"],
      nextActions: ["Run npm test"],
      agents: [{
        workspaceId: "wB",
        workspaceLabel: "秘书改进",
        paneId: "wB:p1",
        agent: "pi",
        cwd: "/home/example/mishu",
        status: "working",
        sessionId: "01a03-session",
        sessionFile: "/home/example/.pi/agent/sessions/mishu.jsonl",
        observedAt: "2026-08-27T10:00:00.000Z",
      }],
    });

    const markdown = await readFile(result.path, "utf8");
    assert.match(markdown, /Mishu Handoff v1/u);
    assert.match(markdown, /cd '\/home\/example\/mishu' && pi --session '\/home\/example\/\.pi\/agent\/sessions\/mishu\.jsonl'/u);
    assert.match(markdown, /\/mishu handoff/u);
    assert.match(markdown, /wB:p1/u);
    assert.match(markdown, /Use Herdr \+ Pi only/u);
    assert.doesNotMatch(markdown, /super-secret/u);
    assert.match(markdown, /API_TOKEN=<REDACTED>/u);

    const latest = await manager.latestHandoff();
    assert.equal(latest?.path, result.path);
    assert.equal(latest?.sessionId, "01a03-session");
  } finally {
    await rm(stateDir, { recursive: true, force: true });
  }
});
