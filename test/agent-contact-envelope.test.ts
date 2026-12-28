import assert from "node:assert/strict";
import test from "node:test";
import {
  AgentContactAuthority,
  type AgentContactIdentityDirectory,
} from "../src/agent-contact-envelope.ts";
import type { HerdrAgentRuntimeIdentity } from "../src/herdr-agent-identity.ts";

const sender: HerdrAgentRuntimeIdentity = {
  version: 1, role: "primary-secretary", workspaceId: "wA", paneId: "wA:p1", sessionId: "s-main", pid: 101,
  bindingId: "b-main", epoch: 3, boundAt: "2026-08-29T00:00:00.000Z",
};
const advisor: HerdrAgentRuntimeIdentity = {
  version: 1, role: "company-advisor", workspaceId: "wK", paneId: "wK:p2", sessionId: "s-advisor", pid: 202,
  bindingId: "b-advisor", epoch: 4, boundAt: "2026-08-29T00:00:00.000Z",
};

test("Agent contact is accepted only while both sender and target Session epochs are current", async () => {
  let currentAdvisor = advisor;
  const directory: AgentContactIdentityDirectory = {
    verify: async (identity) => identity.bindingId === sender.bindingId || identity.bindingId === currentAdvisor.bindingId,
    resolve: async (workspaceId, paneId) => workspaceId === "wK" && paneId === "wK:p2" ? currentAdvisor : undefined,
  };
  const authority = new AgentContactAuthority(directory, { newMessageId: () => "message-1", now: () => new Date("2026-08-29T01:00:00.000Z") });
  const envelope = await authority.create(sender, { role: "company-advisor", workspaceId: "wK", paneId: "wK:p2" }, "information-only");

  assert.equal(envelope.sender.sessionId, "s-main");
  assert.equal(envelope.target.sessionId, "s-advisor");
  assert.equal(await authority.verify(envelope), true);

  currentAdvisor = { ...advisor, sessionId: "s-advisor-new", bindingId: "b-advisor-new", epoch: 5 };
  assert.equal(await authority.verify(envelope), false);
});

test("authorized execution cannot be packaged without Authorization Evidence", async () => {
  const directory: AgentContactIdentityDirectory = { verify: async () => true, resolve: async () => advisor };
  const authority = new AgentContactAuthority(directory);
  await assert.rejects(authority.create(sender, { role: "company-advisor", workspaceId: "wK", paneId: "wK:p2", observedSessionId: advisor.sessionId }, "authorized-execution"), /Authorization Evidence/u);
});
