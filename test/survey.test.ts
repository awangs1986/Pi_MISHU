import assert from "node:assert/strict";
import test from "node:test";

test("a portable review distinguishes a batch offer, queued questions and an attributed late answer", async () => {
  const { surveyContactPlan, surveyNotice, inquirySupplement } = await import("pi-coffee-mishu/core");
  const askedAt = "2026-12-24T12:00:00.000Z", reportedAt = "2026-12-24T12:01:00.000Z";
  assert.deepEqual(surveyContactPlan([]), []);
  assert.deepEqual(surveyContactPlan([{}]), ["ask"]);
  assert.deepEqual(surveyContactPlan([{model:"local/test"}, {}, {model:"local/other"}]), ["approval", "model", "approval"]);
  assert.equal(surveyNotice({kind:"heading", askedAt, reportedAt}),
    "全局复盘（提问 2026-12-24T12:00:00.000Z，首报 2026-12-24T12:01:00.000Z）\n\n");
  const token = "0123456789ab";
  assert.match(surveyNotice({kind:"approved", token}), /0123456789ab.*已批准.*一次只联系一个/u);
  assert.match(surveyNotice({kind:"queued", id:"port", token}), /0123456789ab.*port.*已排队.*尚未发送/u);
  assert.match(surveyNotice({kind:"waiting", id:"port", token}), /0123456789ab.*port.*已发出.*等待回信/u);
  assert.match(surveyNotice({kind:"uncertain", token}), /已停止.*无法核实.*不自动重发/u);
  assert.match(surveyNotice({kind:"stopped", token}), /已停止.*仍可回信/u);
  assert.match(surveyNotice({kind:"unavailable"}), /没有可执行的补问操作/u);
  const reply = {title:"海港", id:"port", question:"全局复盘", askedAt, text:"已核对，下一步联调。"};
  assert.equal(inquirySupplement({...reply, truncated:true}),
    "【海港 · port】补报「全局复盘」（2026-12-24T12:00:00.000Z）\nAgent 自报：已核对，下一步联调。（回信已截断）");
  assert.doesNotMatch(inquirySupplement(reply), /截断/u);
});

test("a direct global review reports each chosen conversation with its own evidence and attention", async () => {
  const { surveyIntent, surveyReport } = await import("pi-coffee-mishu/core");
  for (const question of ["帮我复盘一下全局情况", "所有关注的任务进展如何？", "全局复盘"]) {
    assert.deepEqual(surveyIntent(question), { action: "review" });
  }
  for (const question of ["海港的进展", "不要全局复盘", "他说“全局复盘”", "全局复盘并解决所有问题"]) {
    assert.equal(surveyIntent(question), undefined);
  }
  const text = surveyReport([
    { id: "A", title: "海港", engine: "pi", watching: false, status: "running", gap: "missing", contact: "waiting",
      entries: [{ role: "user", text: "核对泊位" }] },
    { id: "B", title: "海港", engine: "codex", watching: true, status: "idle",
      entries: [{ role: "assistant", text: "通过七项，下一步复核。" }] },
  ]);
  assert.match(text, /海港.*A.*pi.*按需.*工作中.*等待回信/u);
  assert.match(text, /海港.*B.*codex.*持续.*通过七项，下一步复核/u);
  assert.doesNotMatch(text, /任务已完成|请先汇报/u);
});

test("the complete request for progress and next steps covers the roster without matching an exclusion", async () => {
  const { surveyIntent } = await import("pi-coffee-mishu/core");
  for (const question of ["我关注的任务进展情况和下一步需要做什么？", "帮我复盘一下所有关注的工作", "复盘全部关注项"]) {
    assert.deepEqual(surveyIntent(question), { action: "review" });
  }
  for (const question of ["我关注的任务", "所有关注", "不要问任何人，复盘全部关注项", "我关注的海港进展如何？"]) {
    assert.equal(surveyIntent(question), undefined);
  }
});

test("a follow-up request keeps the last known progress and next step distinct from the missing update", async () => {
  const { progressGap, surveyReport } = await import("pi-coffee-mishu/core");
  const entries = [
    { role: "assistant", text: "旧方案已废弃。" },
    { role: "assistant", text: "接口已完成，下一步联调。", at: "2026-12-22T10:00:00Z" },
    { role: "user", text: "继续", at: "2026-12-22T11:00:00Z" },
  ] as const;
  const item = { id:"A", title:"海港", engine:"pi", watching:false, status:"running" as const,
    entries, gap:progressGap(entries), contact:"waiting" };
  assert.equal(item.gap, "missing");
  const first = surveyReport([item]);
  assert.match(first, /此前.*10:00:00Z.*接口已完成，下一步联调。/u);
  assert.match(first, /最近要求.*11:00:00Z.*继续.*缺少关键进展.*等待回信/u);
  assert.doesNotMatch(first, /旧方案/u);
  assert.doesNotMatch(surveyReport([{...item, gap:"unknown"}]), /接口已完成|继续|联调/u);
});

test("a review keeps prior progress after an acknowledgement of the new request", async () => {
  const {progressGap, surveyReport} = await import("pi-coffee-mishu/core");
  const entries = [
    {role:"assistant", text:"过时的报告。"},
    {role:"assistant", text:"已校验17项，下一步签字。", at:"2026-12-22T10:00:00Z"},
    {role:"user", text:"继续校验", at:"2026-12-22T11:00:00Z"},
    {role:"assistant", text:"收到。"},
  ] as const;
  const item = {id:"A", title:"海港", engine:"pi", watching:false, status:"running" as const,
    entries, gap:progressGap(entries), contact:"waiting"};
  const first = surveyReport([item]);
  assert.match(first, /此前.*10:00:00Z.*已校验17项，下一步签字。.*最近要求.*11:00:00Z.*继续校验.*缺少关键进展.*等待回信/u);
  assert.doesNotMatch(first, /过时的报告|Agent 自报：收到/u);
  assert.doesNotMatch(surveyReport([{...item, gap:"unknown"}]), /已校验|签字|继续校验/u);
});

test("a batch offer names its actual limits and requires the exact approval or stop message", async () => {
  const { surveyIntent, surveyReport } = await import("pi-coffee-mishu/core");
  const token = "0123456789ab";
  const report = surveyReport(["A", "B"].map(id => ({
    id, title: "海港", engine: "pi", status: "idle" as const, entries: [], watching: false,
    model: "fixture/" + id, gap: "missing", contact: "approval",
  })), token);
  assert.match(report, /A.*pi.*fixture\/A.*待批准/u);
  assert.match(report, /B.*pi.*fixture\/B.*待批准/u);
  assert.doesNotMatch(report, /已向|等待回信/u);
  assert.match(report, /最多 2.*并发 1.*共享.*费用/u);
  assert.match(report, /批准复盘补问 0123456789ab/u);
  assert.match(report, /停止复盘补问 0123456789ab/u);
  assert.deepEqual(surveyIntent("批准复盘补问 " + token), { action: "approve", token });
  assert.deepEqual(surveyIntent("停止复盘补问 " + token), { action: "stop", token });
  for (const message of ["批准", "批准复盘补问", "不要批准复盘补问 " + token, "批准复盘补问 " + token + "，再多问一轮"]) {
    assert.equal(surveyIntent(message), undefined);
  }
});
