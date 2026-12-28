import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  FileAgentMessageBus,
  FileHandoffArtifactStore,
  type AgentHandoff,
} from "../src/message-bus.ts";

function handoff(overrides: Partial<AgentHandoff> = {}): AgentHandoff {
  return {
    summary: "P0-S dispatch isolation implementation status",
    confirmedFacts: ["Target binding was refreshed", "Repository root was canonicalized"],
    status: "ready-for-review",
    requestedAction: "Review the bounded changes and report PASS or FAIL",
    contactMode: "information-only",
    evidence: ["npm run check passed"],
    artifacts: [],
    ...overrides,
  };
}

test("Agent Handoff requires structured bounded content and rejects terminal or conversation dumps", async () => {
  const stateDir = await mkdtemp(join(tmpdir(), "mishu-p0s-handoff-"));
  try {
    const bus = new FileAgentMessageBus({ stateDir, maxBodyChars: 4_000, absoluteMaxBodyChars: 8_000 });
    const sent = await bus.send({ sender: "wB:p1", recipient: "wJ:p1", handoff: handoff() });
    assert.equal(sent.handoff.summary, "P0-S dispatch isolation implementation status");

    await assert.rejects(bus.send({
      sender: "wB:p1",
      recipient: "wJ:p1",
      body: "plain unstructured payload",
    }), /structured Agent Handoff/u);

    await assert.rejects(bus.send({
      sender: "wB:p1",
      recipient: "wJ:p1",
      handoff: handoff({ evidence: [`recent output:\n${"terminal line\n".repeat(40)}`] }),
    }), /screen|terminal|raw log/u);

    await assert.rejects(bus.send({
      sender: "wB:p1",
      recipient: "wJ:p1",
      handoff: handoff({ evidence: [Array.from({ length: 65 }, (_, index) => `line ${index}`).join("\n")] }),
    }), /screen|terminal|raw log/u);

    await assert.rejects(bus.send({
      sender: "wA:p1",
      recipient: "w7:p1",
      type: "authorized-execution",
      authorizationRef: "owner-turn-42",
      handoff: handoff({
        contactMode: "authorized-execution",
        authorizationRef: "owner-turn-42",
        requestedAction: "Implement the approved change",
      }),
    }), /Dispatch Quarantine/u);

    await assert.rejects(bus.send({
      sender: "wB:p1",
      recipient: "wJ:p1",
      handoff: handoff({ summary: "x".repeat(4_100) }),
    }), /4000 characters|Handoff Artifact/u);
    assert.equal((await bus.history()).length, 1, "rejected handoffs must not enter durable history");
  } finally {
    await rm(stateDir, { recursive: true, force: true });
  }
});

test("authorized-execution handoffs fail closed without authentic authorization admission", async () => {
  const stateDir = await mkdtemp(join(tmpdir(), "mishu-p0s-auth-handoff-"));
  try {
    const bus = new FileAgentMessageBus({ stateDir });
    await assert.rejects(bus.send({
      sender: "wB:p1",
      recipient: "wA:p1",
      type: "authorized-execution",
      authorizationRef: "caller-supplied-text",
      handoff: {
        summary: "Request execution",
        confirmedFacts: ["Owner identity has not been authenticated"],
        status: "pending",
        requestedAction: "Execute this",
        contactMode: "authorized-execution",
        authorizationRef: "caller-supplied-text",
      },
    }), /authorization admission is unavailable/u);
    assert.equal((await bus.history()).length, 0);
  } finally {
    await rm(stateDir, { recursive: true, force: true });
  }
});

test("the configured inline budget can shrink but never exceed the 8000-character ceiling", async () => {
  const stateDir = await mkdtemp(join(tmpdir(), "mishu-p0s-ceiling-"));
  try {
    const bus = new FileAgentMessageBus({ stateDir, maxBodyChars: 20_000 });
    await assert.rejects(bus.send({
      sender: "wB:p1",
      recipient: "wJ:p1",
      handoff: handoff({ summary: "x".repeat(8_100) }),
    }), /8000 characters|Handoff Artifact/u);
  } finally {
    await rm(stateDir, { recursive: true, force: true });
  }
});

test("Handoff Artifacts stay in neutral storage and support only verified bounded ranges", async () => {
  const stateDir = await mkdtemp(join(tmpdir(), "mishu-p0s-artifact-"));
  const projectRoot = await mkdtemp(join(tmpdir(), "mishu-p0s-project-"));
  try {
    const store = new FileHandoffArtifactStore({
      stateDir,
      now: () => new Date("2026-08-30T00:00:00.000Z"),
      id: () => "artifact-1",
      retentionMs: 60_000,
    });
    const reference = await store.create({
      projectScope: projectRoot,
      content: "line-1\nline-2\nline-3\n",
      sourceCreatedAt: "2026-08-30T00:00:00.000Z",
      suggestedRange: { offset: 0, length: 7 },
    });

    assert.equal(reference.path.startsWith(stateDir), true);
    assert.equal(reference.path.startsWith(projectRoot), false);
    if (process.platform === "win32") {
      // Node synthesizes POSIX permission bits on Windows. Inspect actual
      // inherited and explicit NTFS grants without changing any access rights.
      const audit = execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", `
        $ErrorActionPreference = "Stop"
        $acl = Get-Acl -LiteralPath $env:MISHU_TEST_ARTIFACT
        $sid = [System.Security.Principal.SecurityIdentifier]
        $self = [System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value
        $trusted = @($self, "S-1-5-18", "S-1-5-32-544")
        $grants = @($acl.GetAccessRules($true, $true, $sid) | Where-Object { $_.AccessControlType -eq "Allow" })
        $other = @($grants | Where-Object { $_.IdentityReference.Value -notin $trusted })
        if ($acl.GetOwner($sid).Value -notin $trusted -or !$grants.Count -or $other.Count) { "not private" }
        else { "private" }
      `], { env: { ...process.env, MISHU_TEST_ARTIFACT: reference.path }, encoding: "utf8" });
      assert.equal(audit.trim(), "private", "only the current user, SYSTEM and local Administrators may have access");
    } else {
      assert.equal((await stat(reference.path)).mode & 0o077, 0);
    }
    assert.equal(await store.read(reference, { offset: 0, length: 7 }), "line-1\n");
    await assert.rejects(store.read({ ...reference, path: join(stateDir, "handoff-artifacts", "..", "escape") }, { offset: 0, length: 1 }), /path|traversal/u);
    await assert.rejects(store.read({ ...reference, sha256: "0".repeat(64) }, { offset: 0, length: 1 }), /hash/u);
    await assert.rejects(store.read(reference, { offset: 0, length: 8_001 }), /bounded|8000/u);
    await assert.rejects(store.read({ ...reference, createdAt: "not-a-timestamp" }, { offset: 0, length: 1 }), /timestamp|metadata/u);
    await assert.rejects(store.read({ ...reference, expiresAt: "2026-08-29T23:59:59.000Z" }, { offset: 0, length: 1 }), /retention|metadata/u);
    await assert.rejects(store.create({
      projectScope: projectRoot,
      content: "short",
      sourceCreatedAt: "not-a-timestamp",
    }), /sourceCreatedAt.*timestamp/u);
    await assert.rejects(store.create({
      projectScope: projectRoot,
      content: "short",
      sourceCreatedAt: "2026-08-30T00:00:00.000Z",
      suggestedRange: { offset: 3, length: 3 },
    }), /range exceeds content bounds/u);

    const stored = await readFile(reference.path, "utf8");
    assert.match(stored, /line-2/u);
  } finally {
    await rm(stateDir, { recursive: true, force: true });
    await rm(projectRoot, { recursive: true, force: true });
  }
});
