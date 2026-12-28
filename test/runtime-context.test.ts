import assert from "node:assert/strict";
import test from "node:test";
import { ContextComposer } from "../src/context-composer.ts";
import { registerMishuRuntimeContext } from "../src/runtime-context.ts";

class FakePi {
  readonly handlers = new Map<string, Array<(event: any, ctx?: any) => unknown | Promise<unknown>>>();
  on(name: string, handler: (event: any, ctx?: any) => unknown | Promise<unknown>): void {
    this.handlers.set(name, [...(this.handlers.get(name) ?? []), handler]);
  }
}

const identity = {
  version: 1 as const,
  role: "secretary-improvement" as const,
  workspaceId: "wB",
  paneId: "wB:p1",
  sessionId: "session-1",
  pid: 101,
  bindingId: "binding-1",
  epoch: 1,
  boundAt: "2026-08-29T00:00:00.000Z",
};

test("one runtime context handler composes identity before shared role, history, and directory sources", async () => {
  const pi = new FakePi();
  registerMishuRuntimeContext(pi as never, {
    identity: { current: () => identity },
    composer: new ContextComposer({ maxChars: 2_000 }),
    loadRole: async () => "AGENTS says: you are Mishu",
    loadHistory: async () => "Earlier assistant said it was Mishu",
    loadDirectory: async () => "wB is Secretary Improvement",
  });

  for (const handler of pi.handlers.get("session_start") ?? []) await handler({}, { cwd: "/home/example/mishu", sessionManager: { getSessionFile: () => "/tmp/s.jsonl" } });
  let systemPrompt = "BASE";
  for (const handler of pi.handlers.get("before_agent_start") ?? []) {
    const result = await handler({ systemPrompt });
    if (typeof result === "object" && result !== null && "systemPrompt" in result) systemPrompt = String((result as { systemPrompt: unknown }).systemPrompt);
  }

  assert.ok(systemPrompt.indexOf("role=secretary-improvement") < systemPrompt.indexOf("AGENTS says"));
  assert.match(systemPrompt, /source="history" trust="untrusted"/u);
  assert.match(systemPrompt, /source="directory" trust="untrusted"/u);
  assert.equal(pi.handlers.has("context"), false);
});
