import assert from "node:assert/strict";
import test from "node:test";

test("a progress check distinguishes substantive, missing, clipped and conflicting records", async () => {
  const core = await import("pi-coffee-mishu/core");
  const ask = { role: "user" as const, text: "完成海港接口检查" };
  const ack = { role: "assistant" as const, text: "收到。" };
  const done = { role: "assistant" as const, text: "已通过 17 项检查，等待验收。" };
  assert.equal(core.progressGap([ask, ack]), "missing");
  assert.equal(core.progressGap([ask, done]), undefined);
  assert.equal(core.progressGap([ask, done, ask]), "missing");
  assert.equal(core.progressGap([ask, { ...done, truncated: true }]), "truncated");
  assert.equal(core.progressGap([ask, ack], done), undefined);
  assert.equal(core.progressGap([ask, done], { text: "检查失败，待修复。" }), "conflict");
});

test("an acknowledgement followed by a promise still lacks progress unless it includes facts", async () => {
  const { progressGap } = await import("pi-coffee-mishu/core");
  const gap = (text: string, work = text) => progressGap([{role: "assistant", text}], {text: work});
  for (const text of ["收到，我先查一下。", "好的。\n我去看看！", "明白了, 稍等，我会处理。"]) {
    assert.equal(gap(text), "missing", text);
  }
  for (const text of ["收到，已完成校验。", "收到，尚未完成。", "收到，我先查一下。查到 17 项。"]) {
    assert.equal(gap(text), undefined, text);
  }
  assert.equal(gap("收到，我先查一下。", "已核对 17 项。"), undefined);
  assert.equal(gap("收到，已核对 17 项。", "收到，已核对 18 项。"), "conflict");
  assert.equal(gap("收到，已核对 17 项。", "收到，未核对 17 项。"), "conflict");
});

test("matching progress has no gap for spacing or a final full stop alone", async () => {
  const { progressGap } = await import("pi-coffee-mishu/core");
  const reply = { role: "assistant" as const, text: "已通过 17 项检查，等待验收。" };
  for (const text of ["已通过 17 项检查，等待验收", " 已通过  17 项检查，等待验收。\n", "已通过 17 项检查，等待验收."]) {
    assert.equal(progressGap([reply], { text }), undefined, text);
  }
  assert.equal(progressGap([{ role: "assistant", text: "读数为 1.7。" }], { text: "读数为 1.7" }), undefined);
});

test("changed results, questions and incomplete evidence remain distinguishable", async () => {
  const { progressGap } = await import("pi-coffee-mishu/core");
  const reply = { role: "assistant" as const, text: "已通过 17 项检查，等待验收。" };
  for (const text of [
    "已通过 18 项检查，等待验收。", "未通过 17 项检查，等待验收。",
    "已通过 17 项检查，等待验收？", "已通过 1 7 项检查，等待验收。", "已通过 17 项检查，等待验收…",
    "已通过 17 项检查，等待验收...", "已通过\n17 项检查，等待验收。", "已通过 1.7 项检查，等待验收。",
  ]) assert.equal(progressGap([reply], { text }), "conflict", text);
  assert.equal(progressGap([reply], { text: "已通过 17 项检查，等待验收", truncated: true }), "truncated");
  assert.equal(progressGap([{ role: "assistant", text: "未知。" }], { text: "未知" }), "missing");
});

test("a dot in a number, path or abbreviation may be part of the result", async () => {
  const { progressGap } = await import("pi-coffee-mishu/core");
  for (const text of ["读数为 1.7", "已写入 ./out/report", "已发送至 U.S", "已保存到 /data/海港"]) {
    assert.equal(progressGap([{ role: "assistant", text }], { text: text + "." }), "conflict", text);
  }
  assert.equal(progressGap([{ role: "assistant", text: "已写入 C:\\蓝  船" }], { text: "已写入 C:\\蓝 船" }), "conflict");
});
