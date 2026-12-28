import assert from "node:assert/strict";
import test from "node:test";
import { ApprovalRouter } from "../src/approval-router.ts";

test("destructive actions cannot receive persistent approval scope", async () => {
  const router = new ApprovalRouter({ notify: () => undefined, id: () => "approval-risk", now: () => "2026-08-29T00:00:00.000Z" });
  const pending = router.open({
    source: "picode",
    operation: "delete production data",
    reason: "requested cleanup",
    riskClass: "destructive",
  });

  await assert.rejects(router.respond("approval-risk", "global"), /destructive.*once/u);
  assert.deepEqual(await pending.promise, { outcome: "denied", remote: false });
});
