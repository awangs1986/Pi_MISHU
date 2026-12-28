import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { registerRoleMemoryContext } from "../src/role-memory-context.ts";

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

test("startup and reload keep Mishu role and non-sensitive memo notes in every system prompt", async () => {
  const directory = await mkdtemp(join(tmpdir(), "mishu-role-memory-"));
  const agentsPath = join(directory, "AGENTS.md");
  const memoPath = join(directory, "MEMO.md");
  try {
    await writeFile(agentsPath, "# Mishu role\n默认称呼用户为老板。\n重大功能先汇报对齐。\n");
    await writeFile(memoPath, "# Notes\n老板偏好后台静默 Watchdog。\n路由器密码为 secret-value。\n");

    const pi = new FakePi();
    registerRoleMemoryContext(pi as never, { agentsPath, memoPath });
    await pi.emit("session_start", { reason: "startup" }, { cwd: directory });

    const [first] = await pi.emit("before_agent_start", { systemPrompt: "BASE" }, {}) as Array<{ systemPrompt: string }>;
    assert.match(first.systemPrompt, /默认称呼用户为老板/u);
    assert.match(first.systemPrompt, /重大功能先汇报对齐/u);
    assert.match(first.systemPrompt, /老板偏好后台静默 Watchdog/u);
    assert.doesNotMatch(first.systemPrompt, /secret-value/u);
    assert.match(first.systemPrompt, /<REDACTED>/u);

    await writeFile(memoPath, "# Notes\n老板新增偏好：汇报要简洁。\n");
    await pi.emit("session_start", { reason: "reload" }, { cwd: directory });
    const [reloaded] = await pi.emit("before_agent_start", { systemPrompt: "BASE" }, {}) as Array<{ systemPrompt: string }>;
    assert.match(reloaded.systemPrompt, /老板新增偏好：汇报要简洁/u);
    assert.doesNotMatch(reloaded.systemPrompt, /后台静默 Watchdog/u);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("missing role or memo files do not break model startup", async () => {
  const directory = await mkdtemp(join(tmpdir(), "mishu-role-memory-missing-"));
  try {
    const pi = new FakePi();
    registerRoleMemoryContext(pi as never, {
      agentsPath: join(directory, "AGENTS.md"),
      memoPath: join(directory, "MEMO.md"),
    });
    await pi.emit("session_start", { reason: "new" }, { cwd: directory });
    const [result] = await pi.emit("before_agent_start", { systemPrompt: "BASE" }, {}) as Array<{ systemPrompt: string } | undefined>;
    assert.equal(result, undefined);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
