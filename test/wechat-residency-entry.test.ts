import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { WeChatResidencyEntry, WeChatResidencyEntrypoint, renderWeChatSystemdUnit } from "../src/wechat-residency-entry.ts";

test("residency entry renders a Restart=always user unit without invoking systemctl", async () => {
  const stateDir = await mkdtemp(join(tmpdir(), "mishu-wechat-entry-"));
  try {
    const unit = renderWeChatSystemdUnit({ executable: "/home/example/mishu/bin/mishu-wechatd", stateDir });
    assert.match(unit, /Restart=always/u);
    assert.match(unit, /ExecStart=.*mishu-wechatd/u);
    assert.match(unit, /PICODE_MISHU_STATE_DIR=/u);
    assert.doesNotMatch(unit, /systemctl (?:enable|start|daemon-reload)/u);
    const entry = new WeChatResidencyEntry();
    const path = await entry.writeUnitFile({ executable: "/home/example/mishu/bin/mishu-wechatd", stateDir });
    assert.equal(await readFile(path, "utf8"), unit);
  } finally {
    await rm(stateDir, { recursive: true, force: true });
  }
});

test("residency entry owns the manager lifecycle and periodically reconciles without systemctl", async () => {
  const calls: string[] = [];
  let handler: (() => void) | undefined;
  const entry = new WeChatResidencyEntrypoint({
    manager: {
      async start() { calls.push("start"); },
      async reconcile() { calls.push("reconcile"); },
      async stop() { calls.push("stop"); },
    },
    intervalMs: 1_000,
    timers: {
      setInterval(callback) { handler = callback; return 1 as unknown as ReturnType<typeof setInterval>; },
      clearInterval() { calls.push("clear"); },
    },
  });
  await entry.start();
  handler?.();
  await new Promise<void>((resolve) => setImmediate(resolve));
  await entry.stop();
  assert.deepEqual(calls, ["start", "reconcile", "clear", "stop"]);
});
