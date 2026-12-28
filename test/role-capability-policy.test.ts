import assert from "node:assert/strict";
import test from "node:test";
import { RoleCapabilityPolicy } from "../src/role-capability-policy.ts";

const advisor = {
  version: 1 as const,
  role: "company-advisor" as const,
  workspaceId: "wK",
  paneId: "wK:p2",
  sessionId: "advisor-session",
  pid: 101,
  bindingId: "advisor-binding",
  epoch: 1,
  boundAt: "2026-08-29T00:00:00.000Z",
};

test("Company Advisor can research but local code mutation is denied without asking the model", () => {
  const policy = new RoleCapabilityPolicy();

  assert.equal(policy.evaluate({ identity: advisor, toolName: "web_search", arguments: { query: "architecture" } }).decision, "allow");
  const mutation = policy.evaluate({ identity: advisor, toolName: "edit", arguments: { path: "src/index.ts" } });
  assert.equal(mutation.decision, "deny");
  assert.equal(mutation.riskClass, "local-change");
  assert.match(mutation.reason, /company-advisor.*local-change/u);
});

test("information-only Agent contact does not require execution Authorization Evidence", () => {
  const primary = { ...advisor, role: "primary-secretary" as const, workspaceId: "wA", paneId: "wA:p1" };
  const policy = new RoleCapabilityPolicy();
  const contact = policy.evaluate({ identity: primary, toolName: "herdr_supervisor", arguments: { action: "instruct", contactMode: "information-only" } });
  assert.equal(contact.decision, "allow");
  assert.equal(contact.capability, "agent-contact");
});

test("secretary-improvement can reach bounded P0-S QA authorization, but not arbitrary control", () => {
  const secretary = { ...advisor, role: "secretary-improvement" as const, workspaceId: "wB", paneId: "wB:p1" };
  const policy = new RoleCapabilityPolicy();
  const qa = policy.evaluate({
    identity: secretary,
    toolName: "herdr_supervisor",
    arguments: { action: "instruct", contactMode: "authorized-execution", controlAction: "read-only-p0s-qa" },
  });
  assert.equal(qa.decision, "allow");
  assert.equal(qa.capability, "agent-contact");

  const arbitrary = policy.evaluate({
    identity: secretary,
    toolName: "herdr_supervisor",
    arguments: { action: "instruct", contactMode: "authorized-execution", controlAction: "dispatch" },
    authorizationRef: "owner-ref",
  });
  assert.equal(arbitrary.decision, "deny");
  assert.equal(arbitrary.capability, "agent-control");
});

test("all roles may exchange information-only handoffs but not gain Agent control", () => {
  const tester = { ...advisor, role: "company-tester" as const, workspaceId: "wJ", paneId: "wJ:p1" };
  const policy = new RoleCapabilityPolicy();
  assert.equal(policy.evaluate({ identity: tester, toolName: "mishu_message", arguments: { action: "send", type: "result" } }).decision, "allow");
  assert.equal(policy.evaluate({ identity: tester, toolName: "mishu_message", arguments: { action: "ack" } }).decision, "allow");
  assert.equal(policy.evaluate({ identity: tester, toolName: "mishu_message", arguments: { action: "artifact-store" } }).decision, "allow");
  assert.equal(policy.evaluate({ identity: tester, toolName: "mishu_message", arguments: { action: "send", type: "authorized-execution" }, authorizationRef: "forged" }).decision, "deny");
});

test("read-only shell inspection is observation, not a local code change", () => {
  const policy = new RoleCapabilityPolicy();
  const inspection = policy.evaluate({ identity: advisor, toolName: "bash", arguments: { command: "git status --short && rg -n TODO src" } });
  assert.equal(inspection.decision, "allow");
  assert.equal(inspection.riskClass, "observe");
});
