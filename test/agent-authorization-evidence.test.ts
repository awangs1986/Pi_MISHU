import assert from "node:assert/strict";
import test from "node:test";
import { HmacAgentAuthorizationEvidence } from "../src/agent-authorization-evidence.ts";
import { parseAgentAuthorizationEvidence } from "../src/agent-contact-envelope.ts";

const input = {
  ownerRef: "owner-turn-42",
  targetRole: "secretary-improvement" as const,
  workspaceId: "wB",
  paneId: "wB:p1",
  sessionId: "session-b",
  bindingId: "binding-b",
  bindingEpoch: 7,
  projectScope: "/home/example/mishu",
  action: "Implement P0-S",
};

test("Authorization Evidence is authenticated, scoped, and expiring", async () => {
  let now = new Date("2026-08-30T00:00:00.000Z");
  const authority = new HmacAgentAuthorizationEvidence({
    secret: "test-owner-authorization-secret-0000000000000000",
    now: () => now,
    ttlMs: 60_000,
  });
  const raw = await authority.mint(input);
  const parsed = parseAgentAuthorizationEvidence(raw);
  assert.equal(await authority.verify(raw, parsed), true);
  assert.equal(await authority.verify(raw, { ...parsed, action: "Different action" }), false);

  const tampered = JSON.stringify({ ...JSON.parse(raw) as object, bindingEpoch: 8 });
  assert.equal(await authority.verify(tampered, parseAgentAuthorizationEvidence(tampered)), false);

  now = new Date("2026-08-30T00:01:00.000Z");
  assert.equal(await authority.verify(raw, parsed), false);
});

test("Authorization Evidence cannot be verified with another authority secret", async () => {
  const now = () => new Date("2026-08-30T00:00:10.000Z");
  const issuer = new HmacAgentAuthorizationEvidence({ secret: "issuer-owner-authorization-secret-000000000000", now });
  const attacker = new HmacAgentAuthorizationEvidence({ secret: "attacker-owner-authorization-secret-000000000", now });
  const raw = await issuer.mint(input);
  assert.equal(await attacker.verify(raw, parseAgentAuthorizationEvidence(raw)), false);
});
