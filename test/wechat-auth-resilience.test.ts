import assert from "node:assert/strict";
import test from "node:test";
import { WeChatAuthResilience, type AuthFailure } from "../src/wechat-auth-resilience.ts";

test("recoverable iLink failures never request QR login", async () => {
  const probes: string[] = [];
  const auth = new WeChatAuthResilience({
    maxProbes: 3,
    probe: async () => { probes.push("probe"); return { kind: "network" }; },
  });

  assert.equal((await auth.observe({ kind: "network", detail: "timeout" })).state, "degraded");
  assert.equal((await auth.observe({ kind: "server", detail: "503" })).state, "degraded");
  assert.equal((await auth.observe({ kind: "rate-limited", detail: "-2" })).state, "degraded");
  assert.equal((await auth.observe({ kind: "unknown", detail: "-2 unknown error" })).state, "degraded");
  assert.equal(probes.length, 0);
});

test("three independent -14 probes are required before confirmed authentication loss", async () => {
  let probeCount = 0;
  const auth = new WeChatAuthResilience({
    maxProbes: 3,
    probe: async () => { probeCount += 1; return { kind: "auth-expired" }; },
  });

  assert.equal((await auth.observe({ kind: "auth-expired", detail: "-14" })).state, "auth_suspected");
  assert.equal((await auth.confirm()).state, "auth_suspected");
  assert.equal((await auth.confirm()).state, "auth_suspected");
  assert.equal((await auth.confirm()).state, "auth_expired");
  assert.equal(probeCount, 3);
});

test("a successful probe restores known-good residency without QR login", async () => {
  let result: "auth-expired" | "healthy" = "auth-expired";
  const auth = new WeChatAuthResilience({
    probe: async () => ({ kind: result }),
  });

  assert.equal((await auth.observe({ kind: "auth-expired", detail: "-14" })).state, "auth_suspected");
  result = "healthy";
  assert.equal((await auth.confirm()).state, "polling");
  assert.equal(auth.status().requiresQr, false);
});
