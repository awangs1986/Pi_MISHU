import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { resolveMishuConfig } from "../src/config.ts";
import { createHerdrAgentIdentityIntegration } from "../src/herdr-agent-identity-integration.ts";

test("the Pi integration derives role from trusted Herdr workspace metadata instead of conversation context", async () => {
  const stateDir = await mkdtemp(join(tmpdir(), "mishu-agent-identity-integration-"));
  const config = resolveMishuConfig({ continuity: { stateDir } }, {});
  const integration = createHerdrAgentIdentityIntegration(config, {
    env: { HERDR_WORKSPACE_ID: "wB", HERDR_PANE_ID: "wB:p1" },
    pid: 101,
  });

  try {
    const binding = await integration.claim({
      sessionManager: {
        getSessionId: () => "conversation-that-says-i-am-mishu",
        getSessionFile: () => "/tmp/session.jsonl",
      },
    });
    assert.equal(binding.role, "secretary-improvement");
    assert.equal(integration.current()?.bindingId, binding.bindingId);
    await integration.release(binding);
  } finally {
    await rm(stateDir, { recursive: true, force: true });
  }
});
