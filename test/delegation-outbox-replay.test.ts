import assert from "node:assert/strict";
import test from "node:test";
import {
  MishuDelegationManager,
  type MishuDelegationBridge,
  type MishuDelegationStateStore,
  type MishuPersistentStateV1,
} from "../src/mishu-delegation.ts";

test("completed delegation notifications remain pending after reload until delivery is acknowledged", () => {
  let state: MishuPersistentStateV1 | undefined = {
    version: 1,
    records: [{
      delegationId: "delegation-1",
      runId: "run-1",
      role: "researcher",
      task: "Research this",
      state: "completed",
      dispatchedAt: "2026-08-29T00:00:00.000Z",
      completedAt: "2026-08-29T00:10:00.000Z",
      summary: "done",
    }],
  };
  const store: MishuDelegationStateStore = {
    load: () => state === undefined ? undefined : structuredClone(state),
    save: (next) => { state = structuredClone(next); },
  };
  const bridge: MishuDelegationBridge = { spawn: async () => ({ runId: "unused" }), stop: async () => undefined, steer: async () => undefined, dispose: () => undefined };
  const manager = new MishuDelegationManager(bridge, { store });

  assert.deepEqual(manager.pendingNotifications().map((record) => record.delegationId), ["delegation-1"]);
  manager.markNotificationDelivered("delegation-1");
  assert.deepEqual(new MishuDelegationManager(bridge, { store }).pendingNotifications(), []);
});
