import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { registerDailyContextRecovery } from "../src/daily-context.ts";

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

function session(cwd: string, timestamp: string, messages: Array<{ timestamp: string; role: "user" | "assistant"; text: string }>): string {
  const rows: unknown[] = [{ type: "session", version: 3, id: randomUUID(), timestamp, cwd }];
  let parentId: string | null = null;
  for (const item of messages) {
    const id = randomUUID().slice(0, 8);
    rows.push({
      type: "message",
      id,
      parentId,
      timestamp: item.timestamp,
      message: item.role === "user"
        ? { role: "user", content: item.text, timestamp: Date.parse(item.timestamp) }
        : {
            role: "assistant",
            content: [{ type: "text", text: item.text }],
            provider: "test",
            model: "test",
            usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
            stopReason: "stop",
            timestamp: Date.parse(item.timestamp),
          },
    });
    parentId = id;
  }
  return `${rows.map((row) => JSON.stringify(row)).join("\n")}\n`;
}

test("reload restores today's earlier Mishu conversations across local session files", async () => {
  const directory = await mkdtemp(join(tmpdir(), "mishu-daily-context-"));
  const cwd = "/home/example/mishu";
  const currentFile = join(directory, "current.jsonl");
  try {
    await writeFile(join(directory, "earlier.jsonl"), session(cwd, "2026-08-25T01:00:00.000Z", [
      { timestamp: "2026-08-25T01:00:01.000Z", role: "user", text: "升级前讨论了 Windows 测试协调" },
      { timestamp: "2026-08-25T01:00:02.000Z", role: "assistant", text: "已联系测试员并等待报告" },
    ]));
    await writeFile(currentFile, session(cwd, "2026-08-25T04:00:00.000Z", [
      { timestamp: "2026-08-25T04:00:01.000Z", role: "user", text: "升级后继续处理 Mishu" },
    ]));
    await writeFile(join(directory, "yesterday.jsonl"), session(cwd, "2026-08-24T08:00:00.000Z", [
      { timestamp: "2026-08-24T08:00:01.000Z", role: "user", text: "昨天的无关聊天" },
    ]));
    await writeFile(join(directory, "other-project.jsonl"), session("/work/other", "2026-08-25T02:00:00.000Z", [
      { timestamp: "2026-08-25T02:00:01.000Z", role: "user", text: "其他项目的私有内容" },
    ]));

    const pi = new FakePi();
    registerDailyContextRecovery(pi as never, { now: () => Date.parse("2026-08-25T05:00:00.000Z") });
    const ctx = { cwd, sessionManager: { getSessionFile: () => currentFile } };
    await pi.emit("session_start", { reason: "reload" }, ctx);

    const originalMessages = [{ role: "user", content: "现在的问题" }];
    const [result] = await pi.emit("context", { messages: originalMessages }, ctx) as Array<{ messages: Array<{ role: string; customType?: string; content: string }> }>;

    assert.equal(result.messages.at(-1)?.content, "现在的问题", "the live user prompt must remain last");
    const restored = result.messages.find((message) => message.customType === "mishu-daily-context");
    assert.ok(restored, "today's earlier Mishu context must be injected into the model context");
    assert.match(restored.content, /升级前讨论了 Windows 测试协调/u);
    assert.match(restored.content, /已联系测试员并等待报告/u);
    assert.match(restored.content, /升级后继续处理 Mishu/u);
    assert.doesNotMatch(restored.content, /昨天的无关聊天/u);
    assert.doesNotMatch(restored.content, /其他项目的私有内容/u);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
