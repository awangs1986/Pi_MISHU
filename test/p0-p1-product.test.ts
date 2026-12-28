import assert from "node:assert/strict";
import test from "node:test";
import { ApprovalRouter } from "../src/approval-router.ts";
import { resolveMishuConfig } from "../src/config.ts";
import {
  HerdrAssignmentTracker,
  HerdrWatchdogManager,
  type HerdrAgentTaskReport,
} from "../src/herdr-watchdog.ts";
import {
  MishuDelegationManager,
  type MishuDelegationBridge,
  type MishuDelegationLaunch,
  type MishuPersistentStateV1,
} from "../src/mishu-delegation.ts";

function bridge(overrides: Partial<MishuDelegationBridge> = {}): MishuDelegationBridge & { launches: MishuDelegationLaunch[] } {
  const launches: MishuDelegationLaunch[] = [];
  return {
    launches,
    async spawn(input) { launches.push(input); return { runId: `run-${launches.length}` }; },
    async stop() {},
    async steer() {},
    dispose() {},
    ...overrides,
  };
}

test("delegation persists records, routes roles, and restores unfinished work as orphaned", async () => {
  let state: MishuPersistentStateV1 | undefined;
  const rpc = bridge();
  const manager = new MishuDelegationManager(rpc, {
    cwd: "/work/app",
    store: { load: () => state, save: (next) => { state = structuredClone(next); } },
    routes: {
      "secretary-2": { agent: "worker-a", model: "provider/model" },
      "secretary-3": { agent: "planner-a" },
      monitor: { agent: "scout-a" },
      researcher: { agent: "researcher-a", skills: ["research"] },
    },
  });
  const dispatched = await manager.dispatch("researcher", "Research package APIs");
  assert.equal(dispatched.state, "running");
  assert.equal(rpc.launches[0]?.agent, "researcher-a");
  assert.deepEqual(rpc.launches[0]?.skill, ["research"]);
  assert.equal(state?.records[0]?.runId, "run-1");

  manager.dispose();
  const restored = new MishuDelegationManager(bridge(), { store: { load: () => state, save: (next) => { state = next; } } });
  assert.equal(restored.get(dispatched.delegationId)?.state, "orphaned");
  restored.dispose();
});

test("delegation circuit breaker prevents repeated RPC timeout spam", async () => {
  let now = 1_000;
  let calls = 0;
  const manager = new MishuDelegationManager(bridge({
    async spawn() { calls += 1; throw new Error("pi-subagents RPC bridge is unavailable in this session"); },
  }), { now: () => now, circuitBreakerMs: 5_000 });

  await assert.rejects(manager.dispatch("secretary-2", "first"), /unavailable/u);
  await assert.rejects(manager.dispatch("secretary-2", "second"), /circuit breaker/u);
  assert.equal(calls, 1);
  now += 5_001;
  await assert.rejects(manager.dispatch("secretary-2", "third"), /unavailable/u);
  assert.equal(calls, 2);
  manager.dispose();
});

test("delegation terminal events are idempotent and notification delivery persists", async () => {
  let state: MishuPersistentStateV1 | undefined;
  const manager = new MishuDelegationManager(bridge(), { store: { load: () => state, save: (next) => { state = structuredClone(next); } } });
  const dispatched = await manager.dispatch("secretary-2", "finish once");
  const event = { runId: dispatched.runId, status: "completed", finalOutput: "done" };
  const completed = manager.onAsyncComplete(event);
  assert.equal(completed?.state, "completed");
  assert.equal(manager.onAsyncComplete(event), undefined);
  manager.markNotificationDelivered(dispatched.delegationId);
  assert.equal(state?.records[0]?.notificationDelivered, true);
  manager.dispose();
});

test("active delegations cannot be retried or cleared, and stop wins a pending spawn race", async () => {
  let releaseSpawn: ((value: { runId: string }) => void) | undefined;
  const stoppedRuns: string[] = [];
  const rpc = bridge({
    async spawn(input) {
      rpc.launches.push(input);
      return await new Promise<{ runId: string }>((resolve) => { releaseSpawn = resolve; });
    },
    async stop(runId) { stoppedRuns.push(runId); },
  });
  const manager = new MishuDelegationManager(rpc);
  const dispatching = manager.dispatch("secretary-2", "race");
  const id = manager.list()[0]?.delegationId;
  assert.ok(id);
  await assert.rejects(manager.retry(id), /still active/u);
  assert.throws(() => manager.clear(id), /cannot be cleared/u);
  await manager.stop(id);
  assert.throws(() => manager.clear(id), /wait for dispatch to settle/u);
  assert.equal(manager.clear(), 0, "bulk clear must retain stopped records while spawn is pending");
  releaseSpawn?.({ runId: "late-run" });
  const result = await dispatching;
  assert.equal(result.state, "stopped");
  assert.deepEqual(stoppedRuns, ["late-run"]);
  manager.dispose();
});

test("approval expires fail-closed, denies transport, redacts evidence, and audits once", async () => {
  let timerHandler: (() => void) | undefined;
  const cleared: unknown[] = [];
  const responses: string[] = [];
  const router = new ApprovalRouter({
    ttlMs: 50,
    now: (() => { let tick = 0; return () => new Date(1_000 + tick++).toISOString(); })(),
    notify() {},
    timers: {
      setTimeout(handler) { timerHandler = handler; return { id: 1 } as unknown as ReturnType<typeof setTimeout>; },
      clearTimeout(handle) { cleared.push(handle); },
    },
  });
  const pending = router.open({
    source: "herdr",
    operation: "danger Authorization: Bearer abc",
    command: "curl -u admin:hunter2 https://user:pass@example.com -H 'Authorization: Token xyz' --password secret --token=hidden",
    reason: '{"token":"qwerty","apiKey":"camel-secret"} AWS_SECRET_ACCESS_KEY=aws-secret X-API-Key: header-secret Cookie: session=cookie-secret',
    evidence: "password=abc token:xyz\n-----BEGIN RSA PRIVATE KEY-----\nprivate-material\n-----END RSA PRIVATE KEY-----",
  }, undefined, {
    onResponse: async (decision) => { responses.push(decision); },
  });
  assert.match(pending.request.evidence ?? "", /<REDACTED>/u);
  assert.doesNotMatch(JSON.stringify(pending.request), /abc|xyz|qwerty|camel-secret|aws-secret|header-secret|cookie-secret|private-material|hidden|hunter2|user:pass/u);
  timerHandler?.();
  const resolution = await pending.promise;
  assert.deepEqual(resolution, { outcome: "denied", remote: false });
  assert.deepEqual(responses, ["deny"]);
  assert.equal(router.history()[0]?.outcome, "expired");
  assert.equal(cleared.length, 1);
  await assert.rejects(router.respond(pending.request.requestId, "once"), /not found|settled/u);
  assert.equal(router.history().length, 1);
});

test("approval cannot complete successfully when TTL fires during a slow response", async () => {
  let timerHandler: (() => void) | undefined;
  let releaseResponse: (() => void) | undefined;
  const responseStarted = new Promise<void>((resolve) => {
    releaseResponse = resolve;
  });
  const router = new ApprovalRouter({
    ttlMs: 50,
    notify() {},
    timers: {
      setTimeout(handler) { timerHandler = handler; return { id: 2 } as unknown as ReturnType<typeof setTimeout>; },
      clearTimeout() {},
    },
  });
  let transportSent = false;
  const pending = router.open({ source: "herdr", operation: "slow", reason: "test" }, undefined, {
    onResponse: async (_action, _request, signal) => {
      releaseResponse?.();
      await new Promise<void>((resolve, reject) => {
        signal.addEventListener("abort", () => reject(signal.reason), { once: true });
        setImmediate(() => { if (!signal.aborted) { transportSent = true; resolve(); } });
      });
    },
  });
  const responding = router.respond(pending.request.requestId, "once");
  await responseStarted;
  timerHandler?.();
  await assert.rejects(responding, /expired/u);
  assert.equal(transportSent, false);
  assert.equal((await pending.promise).outcome, "denied");
  assert.equal(router.history()[0]?.outcome, "expired");
});

test("cancelling an approval aborts an in-flight response transport", async () => {
  let started!: () => void;
  const responseStarted = new Promise<void>((resolve) => { started = resolve; });
  let transportSent = false;
  const router = new ApprovalRouter({ notify() {} });
  const pending = router.open({ source: "herdr", operation: "cancel race", reason: "test" }, undefined, {
    onResponse: async (_action, _request, signal) => {
      started();
      await new Promise<void>((resolve, reject) => {
        signal.addEventListener("abort", () => reject(signal.reason), { once: true });
        setImmediate(() => { if (!signal.aborted) { transportSent = true; resolve(); } });
      });
    },
  });
  const responding = router.respond(pending.request.requestId, "once");
  await responseStarted;
  assert.equal(router.cancel(pending.request.requestId), true);
  await assert.rejects(responding, /settled|cancel/u);
  assert.equal(transportSent, false);
  assert.equal((await pending.promise).outcome, "denied");
  assert.equal(router.history()[0]?.outcome, "cancelled");
});

test("a tracked Herdr assignment reports working to idle exactly once while unrelated agents stay silent", async () => {
  let now = 1_000;
  let trackedStatus: "working" | "idle" = "working";
  let unrelatedStatus: "working" | "idle" = "working";
  const tracker = new HerdrAssignmentTracker({ now: () => now });
  tracker.track({
    paneId: "w7:p1",
    workspaceId: "w7",
    workspaceLabel: "gt7website",
    agent: "pi",
    cwd: "/work/gt7website",
  }, "Prepare the latest production package");
  const reports: HerdrAgentTaskReport[] = [];
  const manager = new HerdrWatchdogManager({
    async list() {
      return [
        {
          agent: "pi", agent_status: trackedStatus, cwd: "/work/gt7website", focused: false,
          pane_id: "w7:p1", tab_id: "w7:t1", workspace_id: "w7", workspace_label: "gt7website", current: false,
        },
        {
          agent: "pi", agent_status: unrelatedStatus, cwd: "/work/other", focused: false,
          pane_id: "w9:p1", tab_id: "w9:t1", workspace_id: "w9", workspace_label: "other", current: false,
        },
      ];
    },
    async readOutput(target) { return target.paneId === "w7:p1" ? "Production package ready\nSHA256 verified" : "done"; },
  }, () => undefined, {
    now: () => now,
    assignments: tracker,
    onSettled: (report) => { reports.push(report); },
  });

  await manager.tick();
  trackedStatus = "idle";
  unrelatedStatus = "idle";
  now += 1_000;
  await manager.tick();
  await manager.tick();

  assert.equal(reports.length, 1);
  assert.equal(reports[0]?.assignment.target.paneId, "w7:p1");
  assert.equal(reports[0]?.terminalStatus, "idle");
  assert.match(reports[0]?.output ?? "", /SHA256 verified/u);
  assert.deepEqual(tracker.list(), []);
  await manager.dispose();
});

test("watchdog publishes every live Herdr snapshot to the persistence seam without user notification", async () => {
  const snapshots: Array<Array<{ pane_id: string; agent_status: string }>> = [];
  let notifications = 0;
  const manager = new HerdrWatchdogManager({
    async list() {
      return [{
        agent: "pi", agent_status: "idle", cwd: "/work/app", focused: false,
        pane_id: "w2:p1", tab_id: "w2:t1", workspace_id: "w2", workspace_label: "PICODE开发", current: false,
      }];
    },
    async readOutput() { return "idle"; },
  }, () => { notifications += 1; }, {
    onSnapshot: (reports) => { snapshots.push(reports.map((report) => ({ pane_id: report.pane_id, agent_status: report.agent_status }))); },
  });

  await manager.tick();
  await manager.tick();
  assert.deepEqual(snapshots, [
    [{ pane_id: "w2:p1", agent_status: "idle" }],
    [{ pane_id: "w2:p1", agent_status: "idle" }],
  ]);
  assert.equal(notifications, 0);
  await manager.dispose();
});

test("an assignment already observed working by Herdr still reports if it settles between watchdog polls", async () => {
  let output = "idle before assignment";
  const tracker = new HerdrAssignmentTracker({ id: () => "fast-assignment" });
  const reports: HerdrAgentTaskReport[] = [];
  const manager = new HerdrWatchdogManager({
    async list() {
      return [{
        agent: "pi", agent_status: "idle", cwd: "/work/fast", focused: false,
        pane_id: "w7:p1", tab_id: "w7:t1", workspace_id: "w7", workspace_label: "gt7website", current: false,
      }];
    },
    async readOutput() { return output; },
  }, () => undefined, { assignments: tracker, onSettled: (report) => { reports.push(report); } });

  await manager.tick();
  tracker.track({ paneId: "w7:p1", workspaceId: "w7", workspaceLabel: "gt7website", agent: "pi", cwd: "/work/fast" }, "Fast task", { activeObserved: true });
  output = "fast task complete";
  await manager.tick();

  assert.equal(reports.length, 1);
  assert.match(reports[0]?.output ?? "", /fast task complete/u);
  await manager.dispose();
});

test("delegation budgets cap one coordination at three, all active work at six, and reject active duplicates", async () => {
  const manager = new MishuDelegationManager(bridge(), { maxPerCoordination: 3, maxActive: 6, cwd: "/work/app" });

  await manager.dispatch("researcher", "research A", { coordinationId: "user-task-1" });
  await assert.rejects(
    manager.dispatch("researcher", "  RESEARCH   A  ", { coordinationId: "user-task-2" }),
    /duplicate.*active|active.*duplicate/iu,
  );
  await manager.dispatch("monitor", "monitor A", { coordinationId: "user-task-1" });
  await manager.dispatch("secretary-3", "plan A", { coordinationId: "user-task-1" });
  await assert.rejects(
    manager.dispatch("secretary-2", "fourth member", { coordinationId: "user-task-1" }),
    /coordination.*limit|limit.*coordination/iu,
  );

  await manager.dispatch("secretary-2", "global four", { coordinationId: "user-task-2" });
  await manager.dispatch("secretary-2", "global five", { coordinationId: "user-task-3" });
  await manager.dispatch("secretary-2", "global six", { coordinationId: "user-task-4" });
  await assert.rejects(
    manager.dispatch("secretary-2", "global seven", { coordinationId: "user-task-5" }),
    /active delegation limit/iu,
  );
  manager.dispose();

  const defaults = new MishuDelegationManager(bridge());
  await defaults.dispatch("researcher", "default one");
  await defaults.dispatch("monitor", "default two");
  await defaults.dispatch("secretary-3", "default three");
  await assert.rejects(defaults.dispatch("secretary-2", "default four"), /coordination.*limit/iu);
  defaults.dispose();
});

test("retry preserves coordination lineage without reviving the terminal record", async () => {
  const manager = new MishuDelegationManager(bridge());
  const first = await manager.dispatch("monitor", "watch once", { coordinationId: "coord-1" });
  manager.onAsyncComplete({ runId: first.runId, status: "failed", error: "temporary" });
  const retried = await manager.retry(first.delegationId);
  assert.equal(retried.coordinationId, "coord-1");
  assert.equal(retried.retryOf, first.delegationId);
  assert.equal(manager.get(first.delegationId)?.state, "failed");
  manager.dispose();
});

test("configuration defaults are quiet and environment overrides stay validated", () => {
  const config = resolveMishuConfig({}, {
    PICODE_MISHU_WORKSPACE_ID: "wZ",
    PICODE_MISHU_RPC_TIMEOUT_MS: "2500",
    PICODE_MISHU_MAX_DELEGATIONS_PER_TASK: "2",
    PICODE_MISHU_MAX_ACTIVE_DELEGATIONS: "5",
    PICODE_HERDR_WATCHDOG: "0",
    PICODE_MISHU_STATE_DIR: "/tmp/mishu-state",
  });
  assert.equal(config.notifications.delegationComplete, "silent");
  assert.equal(config.notifications.approvalRequired, "silent");
  assert.equal(config.masterWorkspaceId, "wZ");
  assert.equal(config.delegation.rpcTimeoutMs, 2500);
  assert.equal(config.delegation.maxPerCoordination, 2);
  assert.equal(config.delegation.maxActive, 5);
  assert.equal(config.watchdog.enabled, false);
  assert.equal(config.continuity.handoffIntervalMs, 900_000);
  assert.equal(config.continuity.snapshotIntervalMs, 30_000);
  assert.equal(config.continuity.stateDir, "/tmp/mishu-state");
  assert.equal(config.messages.maxBodyChars, 4_000);
});
