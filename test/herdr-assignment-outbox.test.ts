import assert from "node:assert/strict";
import test from "node:test";
import {
  HerdrAssignmentTracker,
  type HerdrCoordinationStateStore,
  type HerdrCoordinationStateV1,
} from "../src/herdr-watchdog.ts";

test("a settled Herdr Assignment survives reload in the Notification Outbox and is delivered at most once", () => {
  let persisted: HerdrCoordinationStateV1 | undefined;
  const store: HerdrCoordinationStateStore = {
    load: () => persisted === undefined ? undefined : structuredClone(persisted),
    save: (state) => { persisted = structuredClone(state); },
  };
  const first = new HerdrAssignmentTracker({
    store,
    now: () => 1_000,
    id: () => "assignment-1",
  });
  first.track({
    paneId: "wK:p2",
    workspaceId: "wK",
    workspaceLabel: "公司顾问",
    agent: "pi",
    cwd: "/home/example",
  }, "Review the architecture", { activeObserved: true });
  first.settle("wK:p2", {
    terminalStatus: "done",
    output: "Review complete",
    observedAt: "2026-08-29T00:00:00.000Z",
  });

  const restored = new HerdrAssignmentTracker({ store });
  assert.deepEqual(restored.list(), []);
  assert.deepEqual(restored.pendingNotifications().map((item) => item.notificationId), ["assignment-1:terminal"]);
  assert.equal(restored.pendingNotifications()[0]?.report.output, "Review complete");

  restored.markNotificationDelivered("assignment-1:terminal");
  const afterDelivery = new HerdrAssignmentTracker({ store });
  assert.deepEqual(afterDelivery.pendingNotifications(), []);
});

test("the same execution task cannot be assigned to two live Herdr executors", () => {
  const tracker = new HerdrAssignmentTracker({ now: () => 1_500, id: () => "assignment-exclusive" });
  tracker.track({ paneId: "w2:p1", workspaceId: "w2", workspaceLabel: "PICODE开发", agent: "pi", cwd: "/work/picode" }, "Implement feature X");
  assert.throws(() => tracker.track({ paneId: "wR:p1", workspaceId: "wR", workspaceLabel: "PICODE开发2", agent: "pi", cwd: "/work/picode" }, "Implement feature X"), /already has an active executor/u);
});

test("a restored Assignment whose Herdr pane disappeared becomes orphaned instead of running forever", () => {
  let persisted: HerdrCoordinationStateV1 | undefined;
  const store: HerdrCoordinationStateStore = {
    load: () => persisted === undefined ? undefined : structuredClone(persisted),
    save: (state) => { persisted = structuredClone(state); },
  };
  const tracker = new HerdrAssignmentTracker({ store, now: () => 2_000, id: () => "assignment-missing" });
  tracker.track({
    paneId: "w2:p1",
    workspaceId: "w2",
    workspaceLabel: "PICODE开发",
    agent: "pi",
    cwd: "/work/picode",
  }, "Implement the approved change", { activeObserved: true });

  tracker.reconcileLivePanes(new Set(), "2026-08-29T01:00:00.000Z");

  assert.deepEqual(tracker.list(), []);
  const pending = tracker.pendingNotifications();
  assert.equal(pending[0]?.report.terminalStatus, "orphaned");
  assert.match(pending[0]?.report.output ?? "", /pane disappeared/u);
});
