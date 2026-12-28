import assert from "node:assert/strict";
import test from "node:test";
import {
	createMishuPlugin,
	type MishuPluginDependencies,
	type MishuSessionContext,
} from "../src/plugin.ts";

class FakePi {
	readonly tools: string[] = [];
	readonly commands: string[] = [];
	readonly commandHandlers = new Map<string, (args: string, ctx: unknown) => void | Promise<void>>();
	readonly handlers = new Map<string, Array<(event?: unknown, ctx?: MishuSessionContext) => void | Promise<void>>>();

	registerTool(tool: { name: string }): void {
		this.tools.push(tool.name);
	}

	registerCommand(
		name: string,
		command: { handler(args: string, ctx: unknown): void | Promise<void> },
	): void {
		this.commands.push(name);
		this.commandHandlers.set(name, command.handler);
	}

	on(event: string, handler: (event?: unknown, ctx?: MishuSessionContext) => void | Promise<void>): void {
		const handlers = this.handlers.get(event) ?? [];
		handlers.push(handler);
		this.handlers.set(event, handlers);
	}

	async emit(event: string): Promise<void> {
		for (const handler of this.handlers.get(event) ?? []) await handler();
	}
}

function dependencies(log: string[]): MishuPluginDependencies {
	return {
		delegation: {
			install() {
				log.push("delegation:install");
				return () => {
					log.push("delegation:dispose");
				};
			},
		},
		watchdog: {
			start() {
				log.push("watchdog:start");
				return () => {
					log.push("watchdog:dispose");
				};
			},
		},
		approval: {
			install() {
				log.push("approval:install");
				return () => {
					log.push("approval:dispose");
				};
			},
		},
	};
}

test("disabled Mishu registers no tools, commands, listeners, timers, or integrations", () => {
	const pi = new FakePi();
	const log: string[] = [];

	const runtime = createMishuPlugin(pi, { enabled: false }, dependencies(log));

	assert.equal(runtime.status().enabled, false);
	assert.deepEqual(pi.tools, []);
	assert.deepEqual(pi.commands, []);
	assert.deepEqual([...pi.handlers.keys()], []);
	assert.deepEqual(log, []);
});

test("enabled Mishu owns integrations from session start through idempotent shutdown", async () => {
	const pi = new FakePi();
	const log: string[] = [];
	const runtime = createMishuPlugin(pi, { enabled: true }, dependencies(log));

	assert.equal(runtime.status().enabled, true);
	assert.deepEqual(pi.tools, ["mishu_delegate"]);
	assert.deepEqual(
		pi.commands.sort(),
		["mishu", "mishu-disable", "mishu-enable"].sort(),
	);
	assert.deepEqual(log, []);

	await pi.emit("session_start");
	await pi.emit("session_start");
	assert.deepEqual(log, [
		"delegation:install",
		"approval:install",
		"watchdog:start",
	]);
	assert.equal(runtime.status().running, true);

	await pi.emit("session_shutdown");
	await runtime.dispose();
	assert.deepEqual(log, [
		"delegation:install",
		"approval:install",
		"watchdog:start",
		"watchdog:dispose",
		"approval:dispose",
		"delegation:dispose",
	]);
	assert.equal(runtime.status().running, false);
});

test("startup failure rolls back earlier integrations", async () => {
	const pi = new FakePi();
	const log: string[] = [];
	const deps = dependencies(log);
	deps.approval.install = () => {
		log.push("approval:install");
		throw new Error("approval unavailable");
	};
	createMishuPlugin(pi, { enabled: true }, deps);

	await assert.rejects(pi.emit("session_start"), /approval unavailable/u);
	assert.deepEqual(log, [
		"delegation:install",
		"approval:install",
		"delegation:dispose",
	]);
});

test("concurrent disable and shutdown share one disposal promise and both await complete cleanup", async () => {
	const pi = new FakePi();
	const log: string[] = [];
	let releaseCleanup: (() => void) | undefined;
	let cleanupStarted: (() => void) | undefined;
	const started = new Promise<void>((resolve) => { cleanupStarted = resolve; });
	const deps = dependencies(log);
	deps.watchdog.start = () => {
		log.push("watchdog:start");
		return async () => {
			log.push("watchdog:dispose:start");
			cleanupStarted?.();
			await new Promise<void>((resolve) => { releaseCleanup = resolve; });
			log.push("watchdog:dispose:end");
		};
	};
	const runtime = createMishuPlugin(pi, { enabled: true }, deps);
	await pi.emit("session_start");

	const disable = pi.commandHandlers.get("mishu-disable");
	const sessionShutdown = pi.handlers.get("session_shutdown")?.[0];
	assert.ok(disable);
	assert.ok(sessionShutdown);
	const first = runtime.dispose();
	const second = disable("", {});
	const shutdown = sessionShutdown();
	assert.strictEqual(second, first, "the disable command must return the exact cached promise");
	assert.strictEqual(shutdown, first, "the shutdown handler must return the exact cached promise");

	await started;
	let firstSettled = false;
	let secondSettled = false;
	let shutdownSettled = false;
	void first.then(() => { firstSettled = true; });
	void second.then(() => { secondSettled = true; });
	void Promise.resolve(shutdown).then(() => { shutdownSettled = true; });
	await new Promise<void>((resolve) => setImmediate(resolve));
	assert.deepEqual([firstSettled, secondSettled, shutdownSettled], [false, false, false]);

	releaseCleanup?.();
	await Promise.all([first, second, shutdown]);
	assert.deepEqual(log.slice(-4), [
		"watchdog:dispose:start",
		"watchdog:dispose:end",
		"approval:dispose",
		"delegation:dispose",
	]);
});

test("Mishu exposes continuity commands and the durable Herdr text message tool through plugin seams", async () => {
	const pi = new FakePi();
	const log: string[] = [];
	const deps = dependencies(log);
	deps.continuity = {
		install() {
			log.push("continuity:install");
			return () => { log.push("continuity:dispose"); };
		},
		async command(args) {
			log.push(`continuity:command:${args}`);
			return args === "handoff" ? "handoff written" : undefined;
		},
		async message(input) {
			return { content: [{ type: "text", text: `message:${String((input as { action?: string }).action)}` }], details: input };
		},
	};
	createMishuPlugin(pi, { enabled: true }, deps);
	assert.deepEqual(pi.tools.sort(), ["mishu_delegate", "mishu_message"].sort());
	await pi.emit("session_start");
	const notifications: string[] = [];
	await pi.commandHandlers.get("mishu")?.("handoff", { ui: { notify(message: string) { notifications.push(message); } } });
	assert.deepEqual(notifications, ["handoff written"]);
	assert.ok(log.includes("continuity:install"));
	assert.ok(log.includes("continuity:command:handoff"));
});

test("identity is claimed before adapters, rotates with the Pi Session, and releases on shutdown", async () => {
  const pi = new FakePi();
  const log: string[] = [];
  const deps = dependencies(log);
  let current = 0;
  deps.identity = {
    async claim(ctx, previous) {
      const sessionId = ctx?.sessionManager?.getSessionId?.() ?? "missing";
      log.push(`identity:claim:${sessionId}:${previous?.epoch ?? 0}`);
      current += 1;
      return { version: 1, role: "primary-secretary", workspaceId: "wA", paneId: "wA:p1", sessionId, pid: 1, bindingId: `b${current}`, epoch: current, boundAt: "2026-08-29T00:00:00.000Z" };
    },
    async release(binding) { log.push(`identity:release:${binding.bindingId}`); },
    async isCurrent() { return true; },
    current() { return undefined; },
  };
  const runtime = createMishuPlugin(pi, { enabled: true }, deps);
  const first = { sessionManager: { getSessionId: () => "session-1" } };
  const second = { sessionManager: { getSessionId: () => "session-2" } };
  for (const handler of pi.handlers.get("session_start") ?? []) await handler(undefined, first);
  for (const handler of pi.handlers.get("session_start") ?? []) await handler(undefined, second);
  await runtime.dispose();

  assert.equal(log[0], "identity:claim:session-1:0");
  assert.ok(log.includes("identity:claim:session-2:1"));
  assert.ok(log.includes("identity:release:b2"));
});

test("cleanup attempts every disposer even when one fails", async () => {
	const pi = new FakePi();
	const log: string[] = [];
	const deps = dependencies(log);
	deps.watchdog.start = () => {
		log.push("watchdog:start");
		return () => {
			log.push("watchdog:dispose");
			throw new Error("watchdog cleanup failed");
		};
	};
	const runtime = createMishuPlugin(pi, { enabled: true }, deps);
	await pi.emit("session_start");

	await assert.rejects(runtime.dispose(), /cleanup failed/u);
	assert.deepEqual(log.slice(-3), [
		"watchdog:dispose",
		"approval:dispose",
		"delegation:dispose",
	]);
});
