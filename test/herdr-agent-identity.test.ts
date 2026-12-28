import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  DEFAULT_HERDR_ROLE_REGISTRY,
  FileHerdrAgentIdentityStore,
  HerdrAgentIdentityAuthority,
} from "../src/herdr-agent-identity.ts";

test("the trusted Role Registry rejects lookalike or cross-workspace pane IDs", () => {
  assert.throws(() => DEFAULT_HERDR_ROLE_REGISTRY.resolve("wB", "wB:p1-copy"), /does not belong/u);
  assert.throws(() => DEFAULT_HERDR_ROLE_REGISTRY.resolve("wB", "wA:p1"), /does not belong/u);
  assert.equal(DEFAULT_HERDR_ROLE_REGISTRY.resolve("wB", "wB:p1").role, "secretary-improvement");
});

test("a replacement Session advances the Binding Epoch and invalidates the stale writer", async () => {
  const stateDir = await mkdtemp(join(tmpdir(), "mishu-agent-replacement-"));
  const alive = new Set([101]);
  let bindingNumber = 0;
  const authority = new HerdrAgentIdentityAuthority(
    new FileHerdrAgentIdentityStore(stateDir),
    DEFAULT_HERDR_ROLE_REGISTRY,
    {
      pidAlive: (pid) => alive.has(pid),
      newBindingId: () => `binding-${++bindingNumber}`,
      now: () => new Date("2026-08-30T00:00:00.000Z"),
    },
  );

  try {
    const original = await authority.claim({ workspaceId: "wB", paneId: "wB:p1", sessionId: "session-original", pid: 101 });
    alive.delete(101);
    alive.add(202);
    const replacement = await authority.claim({ workspaceId: "wB", paneId: "wB:p1", sessionId: "session-replacement", pid: 202 });

    assert.equal(replacement.epoch, original.epoch + 1);
    assert.notEqual(replacement.bindingId, original.bindingId);
    assert.equal(await authority.verify(original), false);
    assert.equal(await authority.verify(replacement), true);
    assert.equal((await authority.resolve("wB", "wB:p1"))?.sessionId, "session-replacement");
  } finally {
    await rm(stateDir, { recursive: true, force: true });
  }
});

test("a Herdr Agent keeps its workspace role even when recovered conversation claims another identity", async () => {
  const stateDir = await mkdtemp(join(tmpdir(), "mishu-agent-identity-"));
  const alive = new Set([101]);
  const authority = new HerdrAgentIdentityAuthority(
    new FileHerdrAgentIdentityStore(stateDir),
    DEFAULT_HERDR_ROLE_REGISTRY,
    {
      pidAlive: (pid) => alive.has(pid),
      newBindingId: () => "binding-1",
      now: () => new Date("2026-08-29T00:00:00.000Z"),
    },
  );

  try {
    const binding = await authority.claim({
      workspaceId: "wB",
      paneId: "wB:p1",
      sessionId: "shared-mishu-history",
      pid: 101,
    });

    assert.equal(binding.role, "secretary-improvement");
    assert.equal(binding.workspaceId, "wB");
    assert.equal(binding.projectScope, "/home/example/mishu-dev");
    assert.equal(await authority.verify(binding), true);
    assert.equal(await authority.verify({ ...binding, role: "primary-secretary" }), false);
    assert.equal(await authority.verify({ ...binding, projectScope: "/home/example" }), false);

    await assert.rejects(
      authority.claim({
        workspaceId: "wA",
        paneId: "wA:p1",
        sessionId: "shared-mishu-history",
        pid: 202,
      }),
      /already belongs to secretary-improvement at wB\/wB:p1/u,
    );
  } finally {
    await rm(stateDir, { recursive: true, force: true });
  }
});
