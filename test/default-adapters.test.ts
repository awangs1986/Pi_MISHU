import assert from "node:assert/strict";
import test from "node:test";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { validateToolCall } from "@earendil-works/pi-ai";
import { createDefaultMishuDependencies } from "../src/defaults.ts";
import { createMishuPlugin, type MishuSessionContext } from "../src/plugin.ts";
import { HerdrAssignmentTracker } from "../src/herdr-watchdog.ts";

interface FakeTool {
  name: string;
  parameters: object;
  execute(...args: unknown[]): Promise<unknown>;
}

class FakePi {
  readonly tools = new Map<string, FakeTool>();
  readonly commands = new Map<string, unknown>();
  readonly lifecycle = new Map<string, Array<(event?: unknown, ctx?: MishuSessionContext) => void | Promise<void>>>();
  readonly eventListeners = new Map<string, Set<(value: unknown) => void>>();
  readonly messages: Array<{ message: unknown; options: unknown }> = [];
  readonly executions: Array<{ command: string; args: string[] }> = [];
  agentStatus = "blocked";
  output = "permission required\ncommand: rm -rf build\ncontinue? (y/n)";

  readonly events = {
    on: (name: string, handler: (value: unknown) => void): (() => void) => {
      const listeners = this.eventListeners.get(name) ?? new Set();
      listeners.add(handler);
      this.eventListeners.set(name, listeners);
      return () => {
        listeners.delete(handler);
        if (listeners.size === 0) this.eventListeners.delete(name);
      };
    },
    emit: (name: string, value: unknown): void => {
      if (name === "subagents:rpc:v1:request") {
        const request = value as { requestId: string; method: string };
        this.events.emit(`subagents:rpc:v1:reply:${request.requestId}`, {
          success: true,
          data: request.method === "spawn" ? { details: { asyncId: "run-default-adapter" } } : {},
        });
      }
      for (const handler of this.eventListeners.get(name) ?? []) handler(value);
    },
  };

  registerTool(tool: FakeTool): void {
    this.tools.set(tool.name, tool);
  }

  registerCommand(name: string, command: unknown): void {
    this.commands.set(name, command);
  }

  on(event: string, handler: (event?: unknown, ctx?: MishuSessionContext) => void | Promise<void>): void {
    const handlers = this.lifecycle.get(event) ?? [];
    handlers.push(handler);
    this.lifecycle.set(event, handlers);
  }

  sendMessage(message: unknown, options: unknown): void {
    this.messages.push({ message, options });
  }

  async exec(command: string, args: string[]): Promise<{ stdout: string; stderr: string; code: number }> {
    this.executions.push({ command, args });
    if (args[0] === "api" && args[1] === "snapshot") {
      return {
        stdout: JSON.stringify({
          result: {
            snapshot: {
              agents: [{
                agent: "pi",
                agent_status: this.agentStatus,
                cwd: "/work/app",
                focused: false,
                foreground_cwd: "/work/app",
                pane_id: "w2:p1",
                tab_id: "w2:t1",
                workspace_id: "w2",
              }],
              workspaces: [{ workspace_id: "w2", label: "PICODE开发" }],
            },
          },
        }),
        stderr: "",
        code: 0,
      };
    }
    if (args[0] === "agent" && args[1] === "read") {
      return { stdout: this.output, stderr: "", code: 0 };
    }
    return { stdout: "", stderr: "", code: 0 };
  }

  async emitLifecycle(event: string): Promise<void> {
    const ctx = { sessionManager: { getSessionId: () => "default-adapters-session", getSessionFile: () => "/tmp/default-adapters-session.jsonl" } };
    for (const handler of this.lifecycle.get(event) ?? []) await handler({ type: event }, ctx);
  }
}

test("default watchdog startup failure clears its interval and releases earlier adapters", async () => {
  const pi = new FakePi();
  const intervals: unknown[] = [];
  const cleared: unknown[] = [];
  const timers = {
    setInterval(handler: () => void) {
      const handle = { handler, unref() {} };
      intervals.push(handle);
      return handle as unknown as ReturnType<typeof setInterval>;
    },
    clearInterval(handle: ReturnType<typeof setInterval>) {
      cleared.push(handle);
    },
  };
  pi.exec = async () => { throw new Error("Herdr snapshot unavailable"); };
  createMishuPlugin(
    pi,
    { enabled: true },
    createDefaultMishuDependencies(pi as unknown as ExtensionAPI, {
      identity: false,
      env: {
        HERDR_ENV: "1",
        HERDR_PANE_ID: "wA:p1",
        HERDR_WORKSPACE_ID: "wA",
        PICODE_HERDR_WATCHDOG: "1",
      },
      watchdog: { timers },
      continuity: { periodic: false },
    }),
  );

  await assert.rejects(pi.emitLifecycle("session_start"), /Herdr snapshot unavailable/u);
  assert.equal(intervals.length, 1);
  assert.equal(cleared.length, 1, "the default adapter must not lose a failed manager's disposer");
  assert.equal(pi.eventListeners.size, 0, "startup rollback must release delegation listeners");
});

test("default adapters delegate, relay approval, start watchdog, and release resources", async () => {
  const pi = new FakePi();
  const intervals: Array<{ handler: () => void; unref(): void }> = [];
  const cleared: unknown[] = [];
  const timers = {
    setInterval(handler: () => void) {
      const handle = { handler, unref() {} };
      intervals.push(handle);
      return handle as unknown as ReturnType<typeof setInterval>;
    },
    clearInterval(handle: ReturnType<typeof setInterval>) {
      cleared.push(handle);
    },
  };
  const env = {
    HERDR_ENV: "1",
    HERDR_PANE_ID: "wA:p1",
    HERDR_WORKSPACE_ID: "wA",
    PICODE_HERDR_WATCHDOG: "1",
  };
  const runtime = createMishuPlugin(
    pi,
    { enabled: true },
    createDefaultMishuDependencies(pi as unknown as ExtensionAPI, { env, identity: false, watchdog: { timers }, continuity: { periodic: false } }),
  );

  assert.equal(pi.eventListeners.size, 0);
  assert.equal(intervals.length, 0);

  await pi.emitLifecycle("session_start");
  assert.equal(pi.eventListeners.get("subagent:async-complete")?.size, 1);
  assert.equal(intervals.length, 1);
  assert.equal(pi.tools.has("mishu_approval"), true);
  assert.equal(pi.messages.some(({ message }) => (message as { customType?: string }).customType === "approval-required"), true);

  const delegated = await pi.tools.get("mishu_delegate")?.execute("call-1", {
    action: "dispatch",
    role: "secretary-2",
    task: "Inspect the package loader.",
  }) as { details?: { runId?: string } };
  assert.equal(delegated.details?.runId, "run-default-adapter");

  const approvalTool = pi.tools.get("mishu_approval");
  assert.ok(approvalTool);
  const decisionSchema = (approvalTool.parameters as {
    properties?: { decision?: { enum?: unknown[] } };
  }).properties?.decision;
  assert.deepEqual(decisionSchema?.enum, ["once", "deny"], "the default Herdr transport must expose only supported decisions");

  for (const [index, decision] of decisionSchema?.enum.entries() ?? []) {
    const listed = await approvalTool.execute(`list-${index}`, { action: "list" }) as {
      details?: { requests?: Array<{ requestId: string }> };
    };
    const requestId = listed.details?.requests?.[0]?.requestId;
    assert.ok(requestId);
    const params = validateToolCall([approvalTool] as never, {
      type: "toolCall",
      id: `approval-${index}`,
      name: "mishu_approval",
      arguments: { action: "respond", requestId, decision },
    });
    await approvalTool.execute(`approval-${index}`, params);
    const after = await approvalTool.execute(`after-${index}`, { action: "list" }) as {
      details?: { requests?: unknown[] };
    };
    assert.deepEqual(after.details?.requests, [], `${String(decision)} must clean the pending request`);
    if (index + 1 < (decisionSchema?.enum.length ?? 0)) {
      pi.output = `permission required\ncommand: rm -rf build-${index + 1}\ncontinue? (y/n)`;
      intervals[0]?.handler();
      await new Promise<void>((resolve) => setImmediate(resolve));
    }
  }
  assert.equal(pi.executions.some(({ args }) => args.join(" ") === "pane send-keys w2:p1 y"), true);
  assert.equal(pi.executions.some(({ args }) => args.join(" ") === "pane send-keys w2:p1 n"), true);

  await pi.emitLifecycle("session_shutdown");
  assert.equal(pi.eventListeners.size, 0);
  assert.equal(cleared.length, 1);
  assert.equal(runtime.status().running, false);
});

test("default watchdog reports a Mishu-authored Herdr task when it leaves working", async () => {
  const pi = new FakePi();
  pi.agentStatus = "working";
  pi.output = "building production package";
  const intervals: Array<{ handler: () => void; unref(): void }> = [];
  const tracker = new HerdrAssignmentTracker({ now: () => 1_000, id: () => "assignment-w7" });
  tracker.track({
    paneId: "w2:p1",
    workspaceId: "w2",
    workspaceLabel: "PICODE开发",
    agent: "pi",
    cwd: "/work/app",
  }, "Prepare a verified handoff");
  const runtime = createMishuPlugin(
    pi,
    { enabled: true },
    createDefaultMishuDependencies(pi as unknown as ExtensionAPI, {
      identity: false,
      env: {
        HERDR_ENV: "1",
        HERDR_PANE_ID: "wA:p1",
        HERDR_WORKSPACE_ID: "wA",
        PICODE_HERDR_WATCHDOG: "1",
      },
      assignmentTracker: tracker,
      continuity: { periodic: false },
      watchdog: {
        timers: {
          setInterval(handler) {
            const handle = { handler, unref() {} };
            intervals.push(handle);
            return handle as unknown as ReturnType<typeof setInterval>;
          },
          clearInterval() {},
        },
      },
    }),
  );

  await pi.emitLifecycle("session_start");
  pi.agentStatus = "idle";
  pi.output = "handoff ready\nSHA256 verified";
  intervals[0]?.handler();
  await new Promise<void>((resolve) => setImmediate(resolve));

  const completion = pi.messages.find(({ message }) =>
    (message as { customType?: string }).customType === "mishu-herdr-task-report");
  assert.ok(completion, "a tracked terminal transition must reach Mishu's default notification sink");
  assert.equal((completion.options as { triggerTurn?: boolean }).triggerTurn, true);
  assert.match((completion.message as { content?: string }).content ?? "", /SHA256 verified/u);
  assert.deepEqual(tracker.list(), []);
  await runtime.dispose();
});

test("stale Herdr approvals are cancelled before terminal input when the blocked prompt changes", async () => {
  const pi = new FakePi();
  const intervals: Array<{ handler: () => void; unref(): void }> = [];
  const timers = {
    setInterval(handler: () => void) {
      const handle = { handler, unref() {} };
      intervals.push(handle);
      return handle as unknown as ReturnType<typeof setInterval>;
    },
    clearInterval() {},
  };
  const runtime = createMishuPlugin(
    pi,
    { enabled: true },
    createDefaultMishuDependencies(pi as unknown as ExtensionAPI, {
      identity: false,
      env: {
        HERDR_ENV: "1",
        HERDR_PANE_ID: "wA:p1",
        HERDR_WORKSPACE_ID: "wA",
        PICODE_HERDR_WATCHDOG: "1",
      },
      watchdog: { timers },
      continuity: { periodic: false },
    }),
  );
  await pi.emitLifecycle("session_start");
  const approvalTool = pi.tools.get("mishu_approval");
  assert.ok(approvalTool);

  const first = await approvalTool.execute("list-initial", { action: "list" }) as {
    details?: { requests?: Array<{ requestId: string }> };
  };
  const staleId = first.details?.requests?.[0]?.requestId;
  assert.ok(staleId);

  pi.output = "build completed\n$ ";
  intervals[0]?.handler();
  await new Promise<void>((resolve) => setImmediate(resolve));
  const cleared = await approvalTool.execute("list-cleared", { action: "list" }) as {
    details?: { requests?: unknown[] };
  };
  assert.deepEqual(cleared.details?.requests, [], "a vanished prompt must immediately cancel its approval");
  await assert.rejects(
    approvalTool.execute("respond-stale", { action: "respond", requestId: staleId, decision: "once" }),
    /not found|stale/iu,
  );
  assert.equal(pi.executions.some(({ args }) => args[0] === "pane" && args[1] === "send-keys"), false);

  pi.output = "permission required\ncommand: rm -rf replacement\ncontinue? (y/n)";
  intervals[0]?.handler();
  await new Promise<void>((resolve) => setImmediate(resolve));
  const replacement = await approvalTool.execute("list-replacement", { action: "list" }) as {
    details?: { requests?: Array<{ requestId: string }> };
  };
  const replacementId = replacement.details?.requests?.[0]?.requestId;
  assert.ok(replacementId);

  pi.output = "permission required\ncommand: echo unrelated\ncontinue? (y/n)";
  await assert.rejects(
    approvalTool.execute("respond-replaced", { action: "respond", requestId: replacementId, decision: "once" }),
    /stale|changed|no longer current/iu,
  );
  const afterRejected = await approvalTool.execute("list-after-rejected", { action: "list" }) as {
    details?: { requests?: unknown[] };
  };
  assert.deepEqual(afterRejected.details?.requests, [], "failed stale revalidation must settle fail-closed");
  assert.equal(pi.executions.some(({ args }) => args[0] === "pane" && args[1] === "send-keys"), false);

  await runtime.dispose();
});
