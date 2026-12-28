import assert from "node:assert/strict";
import test from "node:test";
import { registerHerdrDirectoryContext } from "../src/herdr-directory-context.ts";
import type { HerdrAgentReport } from "../src/herdr-supervisor.ts";

type Handler = (event: unknown, ctx: unknown) => unknown | Promise<unknown>;

class FakePi {
  readonly handlers = new Map<string, Handler[]>();

  on(event: string, handler: Handler): void {
    const handlers = this.handlers.get(event) ?? [];
    handlers.push(handler);
    this.handlers.set(event, handlers);
  }

  async emit(event: string, payload: unknown, ctx: unknown): Promise<unknown[]> {
    const results: unknown[] = [];
    for (const handler of this.handlers.get(event) ?? []) results.push(await handler(payload, ctx));
    return results;
  }
}

function agent(overrides: Partial<HerdrAgentReport>): HerdrAgentReport {
  return {
    agent: "pi",
    agent_status: "idle",
    cwd: "/work/project",
    focused: false,
    pane_id: "w1:p1",
    tab_id: "w1:t1",
    workspace_id: "w1",
    workspace_label: "Project",
    current: false,
    ...overrides,
  };
}

test("a fresh Mishu turn automatically receives live Herdr spaces and agent names", async () => {
  const pi = new FakePi();
  let now = 1_000;
  let reports = [
    agent({ workspace_id: "wA", workspace_label: "Mishu", pane_id: "wA:p1", cwd: "/home/example/mishu", current: true }),
    agent({ workspace_id: "wR", workspace_label: "PICODE开发2", pane_id: "wR:p1", cwd: "/work/picode", agent_status: "working" }),
    agent({ workspace_id: "wJ", workspace_label: "公司测试员", pane_id: "wJ:p1", cwd: "/work/qa" }),
  ];
  let lookups = 0;
  registerHerdrDirectoryContext(pi as never, {
    now: () => now,
    ttlMs: 10_000,
    lookup: async () => { lookups += 1; return reports; },
  });

  await pi.emit("session_start", { reason: "new" }, {});
  const [first] = await pi.emit("before_agent_start", { systemPrompt: "BASE" }, {}) as Array<{ systemPrompt: string }>;
  assert.equal(lookups, 1);
  assert.match(first.systemPrompt, /PICODE开发2/u);
  assert.match(first.systemPrompt, /wR:p1/u);
  assert.match(first.systemPrompt, /公司测试员/u);
  assert.match(first.systemPrompt, /\/work\/qa/u);
  assert.match(first.systemPrompt, /working/u);
  assert.match(first.systemPrompt, /当前 Mishu/u);

  reports = [agent({ workspace_id: "wX", workspace_label: "Android测试员", pane_id: "wX:p1", cwd: "/work/android" })];
  now += 11_000;
  const [refreshed] = await pi.emit("before_agent_start", { systemPrompt: "BASE" }, {}) as Array<{ systemPrompt: string }>;
  assert.equal(lookups, 2, "the directory must refresh instead of freezing old pane IDs");
  assert.match(refreshed.systemPrompt, /Android测试员/u);
  assert.doesNotMatch(refreshed.systemPrompt, /PICODE开发2/u);
});

test("Herdr discovery failure does not prevent Mishu from answering", async () => {
  const pi = new FakePi();
  registerHerdrDirectoryContext(pi as never, {
    lookup: async () => { throw new Error("Herdr unavailable"); },
  });
  await pi.emit("session_start", { reason: "startup" }, {});
  const [result] = await pi.emit("before_agent_start", { systemPrompt: "BASE" }, {}) as Array<{ systemPrompt: string } | undefined>;
  assert.equal(result, undefined);
});
