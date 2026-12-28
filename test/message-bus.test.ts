import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { FileAgentMessageBus } from "../src/message-bus.ts";

test("Herdr agents exchange durable text messages with idempotency, authorization labels, and acknowledgements", async () => {
  const stateDir = await mkdtemp(join(tmpdir(), "mishu-message-bus-"));
  try {
    const authorized: string[] = [];
    const bus = new FileAgentMessageBus({
      stateDir,
      now: () => new Date("2026-08-27T13:00:00.000Z"),
      id: () => "msg-1",
      authorizeExecution: async ({ authorizationRef, requestedAction }) => {
        authorized.push(`${authorizationRef}:${requestedAction}`);
      },
    });

    await assert.rejects(bus.send({
      messageId: "rejected-execution",
      sender: "wB:p1",
      recipient: "wA:p1",
      type: "authorized-execution",
      subject: "P4 status",
      handoff: {
        summary: "P4 status",
        confirmedFacts: ["Tests passed"],
        status: "completed",
        requestedAction: "Implement the next step",
        contactMode: "authorized-execution",
      },
    }), /Authorization Evidence/u);

    const handoff = {
      summary: "P4 status",
      confirmedFacts: ["Tests passed; API_TOKEN=do-not-store"],
      status: "completed",
      requestedAction: "Implement the authorized next step",
      contactMode: "authorized-execution" as const,
      authorizationRef: "owner-turn-42",
      artifacts: [],
    };
    const sent = await bus.send({
      messageId: "stable-message",
      sender: "wB:p1",
      recipient: "wA:p1",
      type: "authorized-execution",
      authorizationRef: "owner-turn-42",
      subject: "P4 status",
      handoff,
    });
    assert.equal(sent.type, "authorized-execution");
    assert.match(sent.body, /API_TOKEN=<REDACTED>/u);
    assert.deepEqual(authorized, ["owner-turn-42:Implement the authorized next step"]);

    const duplicate = await bus.send({
      messageId: "stable-message",
      sender: "wB:p1",
      recipient: "wA:p1",
      type: "authorized-execution",
      authorizationRef: "owner-turn-42",
      subject: "P4 status",
      handoff,
    });
    assert.equal(duplicate.messageId, sent.messageId);
    assert.equal((await bus.inbox("wA:p1")).length, 1);

    const acknowledged = await bus.acknowledge(sent.messageId, "wA:p1");
    assert.equal(acknowledged.delivery, "acknowledged");
    assert.equal((await bus.inbox("wA:p1")).length, 0);
    assert.equal((await bus.inbox("wA:p1", { includeAcknowledged: true })).length, 1);
    assert.equal((await bus.history({ sender: "wB:p1" })).length, 1);
    assert.equal(authorized.length, 2);
  } finally {
    await rm(stateDir, { recursive: true, force: true });
  }
});
