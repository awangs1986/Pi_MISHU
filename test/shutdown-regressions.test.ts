import assert from "node:assert/strict";
import test from "node:test";
import {
  HerdrWatchdogManager,
  type WatchdogTarget,
} from "../src/herdr-watchdog.ts";
import { createMishuDelegationBridge } from "../src/mishu-delegation.ts";

const REPORT = {
  agent: "pi",
  agent_status: "blocked" as const,
  cwd: "/work/app",
  current: false,
  focused: false,
  foreground_cwd: "/work/app",
  pane_id: "w2:p1",
  tab_id: "w2:t1",
  workspace_id: "w2",
  workspace_label: "PICODE开发",
};

async function nextTurn(): Promise<void> {
  await new Promise<void>((resolve) => setImmediate(resolve));
}

for (const failurePoint of ["list", "read"] as const) {
  test(`watchdog start disposes its interval after an initial ${failurePoint} failure`, async () => {
    const intervals: Array<{ handler: () => void; unref(): void }> = [];
    const cleared: unknown[] = [];
    const signals: AbortSignal[] = [];
    let listCalls = 0;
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
    const manager = new HerdrWatchdogManager({
      async list(signal) {
        listCalls += 1;
        if (signal !== undefined) signals.push(signal);
        if (failurePoint === "list") throw new Error("initial list failed");
        return [REPORT];
      },
      async readOutput(_target, signal) {
        if (signal !== undefined) signals.push(signal);
        throw new Error("initial read failed");
      },
    }, () => undefined, { timers });

    await assert.rejects(manager.start(), new RegExp(`initial ${failurePoint} failed`, "u"));
    assert.equal(intervals.length, 1, "start must create exactly one polling interval");
    assert.equal(cleared.length, 1, "failed start must clear its polling interval before rejecting");
    assert.equal(signals.every((signal) => signal.aborted), true, "failed start must abort owned I/O signals");

    intervals[0]?.handler();
    await nextTurn();
    assert.equal(listCalls, 1, "a failed start must leave no live interval callback");
  });
}

test("watchdog dispose aborts and awaits an in-flight tick without rebuilding records or firing callbacks", async () => {
  let releaseOutput: ((value: string) => void) | undefined;
  let outputSignal: AbortSignal | undefined;
  let outputStarted: (() => void) | undefined;
  const started = new Promise<void>((resolve) => { outputStarted = resolve; });
  const blocked: WatchdogTarget[] = [];
  const alerts: string[] = [];
  const manager = new HerdrWatchdogManager({
    async list() { return [REPORT]; },
    async readOutput(_target, signal) {
      outputSignal = signal;
      outputStarted?.();
      return await new Promise<string>((resolve) => { releaseOutput = resolve; });
    },
  }, (alert) => { alerts.push(alert.watchdogId); }, {
    thresholdMs: 1,
    onBlocked: ({ target }) => { blocked.push(target); },
  });

  const ticking = manager.tick();
  await started;

  let disposeSettled = false;
  const disposing = Promise.resolve(manager.dispose()).then(() => { disposeSettled = true; });
  await nextTurn();

  assert.equal(outputSignal?.aborted, true, "dispose must abort the active Herdr I/O signal");
  assert.equal(disposeSettled, false, "dispose must await the active tick");

  releaseOutput?.("permission required\ncontinue? (y/n)");
  await Promise.all([ticking, disposing]);

  assert.deepEqual(manager.list(), []);
  assert.deepEqual(blocked, []);
  assert.deepEqual(alerts, []);
});

test("watchdog dispose awaits a callback already owned by the active tick", async () => {
  let releaseBlocked: (() => void) | undefined;
  let blockedStarted: (() => void) | undefined;
  const started = new Promise<void>((resolve) => { blockedStarted = resolve; });
  const manager = new HerdrWatchdogManager({
    async list() { return [REPORT]; },
    async readOutput() { return "permission required\ncontinue? (y/n)"; },
  }, () => undefined, {
    onBlocked: async () => {
      blockedStarted?.();
      await new Promise<void>((resolve) => { releaseBlocked = resolve; });
    },
  });

  const ticking = manager.tick();
  await started;
  let disposeSettled = false;
  const disposing = Promise.resolve(manager.dispose()).then(() => { disposeSettled = true; });
  await nextTurn();

  assert.equal(disposeSettled, false, "shutdown must not finish while a watchdog callback is still running");
  releaseBlocked?.();
  await Promise.all([ticking, disposing]);
  assert.deepEqual(manager.list(), []);
});

test("delegation bridge disposal clears pending RPC resources and rejects with an explicit cancellation error", async () => {
  const listeners = new Map<string, Set<(value: unknown) => void>>();
  const cleared: unknown[] = [];
  const timers = {
    setTimeout(_handler: () => void, _delayMs: number) {
      return { timer: true } as unknown as ReturnType<typeof setTimeout>;
    },
    clearTimeout(handle: ReturnType<typeof setTimeout>) { cleared.push(handle); },
  };
  const events = {
    on(name: string, handler: (value: unknown) => void): () => void {
      const handlers = listeners.get(name) ?? new Set();
      handlers.add(handler);
      listeners.set(name, handlers);
      return () => {
        handlers.delete(handler);
        if (handlers.size === 0) listeners.delete(name);
      };
    },
    emit() {},
  };
  const bridge = createMishuDelegationBridge(events, 60_000, timers);
  const pending = bridge.spawn({
    agent: "worker",
    task: "wait forever",
    async: true,
    clarify: false,
    context: "fresh",
    notifyChannels: ["event", "async", "intercom"],
  });

  assert.equal(listeners.size, 1);
  bridge.dispose?.();

  await assert.rejects(pending, /cancelled.*disposed|disposed.*cancelled/iu);
  assert.equal(listeners.size, 0, "reply listener must be unsubscribed");
  assert.equal(cleared.length, 1, "RPC timeout must be cleared");
});

test("blocked prompt identity changes clear the previous generation before notifying a replacement", async () => {
  let output = "permission required\ncommand: rm -rf first\ncontinue? (y/n)";
  const events: string[] = [];
  const manager = new HerdrWatchdogManager({
    async list() { return [REPORT]; },
    async readOutput() { return output; },
  }, () => undefined, {
    onBlocked: ({ output: evidence }) => { events.push(`blocked:${evidence}`); },
    onBlockedCleared: () => { events.push("cleared"); },
  });

  await manager.tick();
  output = "permission required\ncommand: rm -rf replacement\ncontinue? (y/n)";
  await manager.tick();
  assert.deepEqual(events, [
    "blocked:permission required\ncommand: rm -rf first\ncontinue? (y/n)",
    "cleared",
    "blocked:permission required\ncommand: rm -rf replacement\ncontinue? (y/n)",
  ]);

  output = "build completed\n$ ";
  await manager.tick();
  assert.equal(events.at(-1), "cleared", "a disappeared prompt must clear while status remains blocked");
  await manager.dispose();
});
