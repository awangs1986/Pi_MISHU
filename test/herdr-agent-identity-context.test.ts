import assert from "node:assert/strict";
import test from "node:test";
import { formatHerdrAgentIdentityContext } from "../src/herdr-agent-identity-context.ts";

test("the model receives only a compact trusted role assertion while Session and lease data stay local", () => {
  const content = formatHerdrAgentIdentityContext({
    version: 1,
    role: "secretary-improvement",
    workspaceId: "wB",
    paneId: "wB:p1",
    sessionId: "secret-session-value",
    pid: 101,
    bindingId: "secret-binding-value",
    epoch: 9,
    boundAt: "2026-08-29T00:00:00.000Z",
  });

  assert.equal(content, "[HERDR_ID role=secretary-improvement workspace=wB]\n我是秘书改进，不是主秘书 Mishu；我只负责经授权的秘书系统开发与验证。");
  assert.doesNotMatch(content, /secret-session-value|secret-binding-value|epoch/u);
});
