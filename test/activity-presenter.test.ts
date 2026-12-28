import assert from "node:assert/strict";
import test from "node:test";
import { ActivityPresenter } from "../src/activity-presenter.ts";

test("terminal execution is presented as settled, not as business success without verification evidence", () => {
  const presenter = new ActivityPresenter();
  const result = presenter.present({
    activityId: "assignment-1",
    kind: "herdr-assignment",
    state: "completed",
    summary: "Agent returned to done",
    businessOutcome: "unverified",
  });

  assert.equal(result.notificationId, "assignment-1:completed");
  assert.equal(result.requiresAttention, false);
  assert.match(result.text, /execution settled/u);
  assert.match(result.text, /verification required/u);
  assert.doesNotMatch(result.text, /success|passed/u);
});

test("waiting-user and orphaned states are attention-worthy and use stable local notification identities", () => {
  const presenter = new ActivityPresenter();
  const waiting = presenter.present({ activityId: "approval-7", kind: "approval", state: "waiting-user", summary: "Owner decision required" });
  const orphaned = presenter.present({ activityId: "assignment-9", kind: "herdr-assignment", state: "orphaned", summary: "Pane disappeared" });

  assert.equal(waiting.requiresAttention, true);
  assert.equal(waiting.notificationId, "approval-7:waiting-user");
  assert.equal(orphaned.requiresAttention, true);
  assert.match(orphaned.text, /orphaned/u);
});
