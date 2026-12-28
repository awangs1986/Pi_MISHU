import assert from "node:assert/strict";
import test from "node:test";
import { registerRoleCapabilityGuard } from "../src/role-capability-guard.ts";

class FakePi {
  handler?: (event: { toolName: string; input: unknown }, ctx?: unknown) => unknown | Promise<unknown>;
  on(name: string, handler: (event: { toolName: string; input: unknown }, ctx?: unknown) => unknown | Promise<unknown>): void {
    if (name === "tool_call") this.handler = handler;
  }
}

const advisor = {
  version: 1 as const, role: "company-advisor" as const, workspaceId: "wK", paneId: "wK:p2", sessionId: "s", pid: 1,
  bindingId: "b", epoch: 1, boundAt: "2026-08-29T00:00:00.000Z",
};

test("the Pi tool_call guard blocks role violations locally before tool execution", async () => {
  const pi = new FakePi();
  registerRoleCapabilityGuard(pi as never, { current: () => advisor });

  assert.deepEqual(await pi.handler?.({ toolName: "edit", input: { path: "src/index.ts" } }), {
    block: true,
    reason: "company-advisor is not allowed to perform capability local-change (local-change)",
  });
  assert.equal(await pi.handler?.({ toolName: "web_search", input: { query: "architecture" } }), undefined);
});

test("an executor receives external-effect Authorization Evidence from the local Herdr contact header", async () => {
  const pi = new FakePi();
  const administrator = { ...advisor, role: "network-administrator" as const, workspaceId: "wW", paneId: "wW:p1" };
  registerRoleCapabilityGuard(pi as never, { current: () => administrator });
  const authorized = {
    sessionManager: {
      getBranch: () => [{ type: "message", message: { role: "user", content: "[授权执行 ref=owner-turn-42]\nDeploy the approved package" } }],
    },
  };

  assert.equal(await pi.handler?.({ toolName: "bash", input: { command: "ssh production deploy" } }, authorized), undefined);
  assert.deepEqual(await pi.handler?.({ toolName: "bash", input: { command: "ssh production deploy" } }, {
    sessionManager: { getBranch: () => [{ type: "message", message: { role: "user", content: "[仅信息通知]\nDeployment report" } }] },
  }), {
    block: true,
    reason: "external-effect requires explicit Authorization Evidence",
  });
});
