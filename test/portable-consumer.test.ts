import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const packageRoot = dirname(dirname(fileURLToPath(import.meta.url)));

function npm(cwd: string, ...args: string[]) {
  const cli = process.env.npm_execpath ?? (process.platform === "win32"
    ? join(dirname(process.execPath), "node_modules", "npm", "bin", "npm-cli.js") : undefined);
  return execFileSync(cli ? process.execPath : "npm", [...(cli ? [cli] : []), ...args],
    { cwd, encoding: "utf8", timeout: 60000 }).trim();
}

// Exercise the installable artifact. Development dependencies and source
// aliases in the plugin checkout must not make the consumer pass.
test("an isolated host installs the packed core and distinguishes an inquiry from authorized work", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "mishu-portable-"));
  try {
    const archive = npm(packageRoot, "pack", "--silent", "--ignore-scripts", "--pack-destination", cwd);
    await writeFile(join(cwd, "package.json"), '{"private":true,"type":"module"}');
    npm(cwd, "install", "--offline", "--no-audit", "--no-fund", "--ignore-scripts", "--package-lock=true", "./" + archive);
    const lock = JSON.parse(await readFile(join(cwd, "package-lock.json"), "utf8"));
    assert.deepEqual(Object.keys(lock.packages).sort(), ["", "node_modules/pi-coffee-mishu"]);
    const file = join(cwd, "host.mts");
    await writeFile(file, `
      import { handoffPrompt, surveyContactPlan, surveyNotice, inquirySupplement, isSupervisionRequest,
        wechatProgressReply, wechatReplyNotice, queuedActionRefusal, type SurveyItem } from "pi-coffee-mishu/core";
      const inquiry: string = handoffPrompt({kind:"inquiry"});
      if (inquiry !== "「仅信息通知」请只根据本对话已有事实说明当前进展、未决事项和下一步。不要执行工作、解决问题或代答审批。")
        throw Error("The target needs a read-only question");
      const work: string = handoffPrompt({kind:"assignment", work:"核对接口，保留原参数。"});
      if (work !== "「授权执行」仅限以下工作。原生审批由用户决定，遇到阻塞请停下说明。\\n核对接口，保留原参数。")
        throw Error("The authorized work or its constraints changed");
      const item: SurveyItem = {id:"A", title:"海港", engine:"local", watching:true, status:"idle",
        entries:[{role:"assistant", text:"已完成复核。"}]};
      const reply = wechatProgressReply(item, false);
      if (typeof reply === "string" || reply.compact !== "海港已完成复核。" ||
          !wechatReplyNotice({kind:"correction", answer:reply.report}).includes("已完成复核。"))
        throw Error("Missing attributed phone reply");
      const refusal: string = queuedActionRefusal();
      if (refusal !== "无法核实这条排队消息原来的目标或授权，未执行。请核对完整 ID 后重新发送。")
        throw Error("Missing refusal for a changed queued instruction");
      const askedAt = "2026-12-24T12:00:00Z";
      const supplement = inquirySupplement({id:"A", title:"海港", question:"全局复盘", askedAt, text:"已完成复核。"});
      if (!isSupervisionRequest("持续关注海港") || surveyContactPlan([{}])[0] !== "ask" ||
          !surveyNotice({kind:"heading", askedAt, reportedAt:"2026-12-24T12:01:00Z"}).includes(askedAt) ||
          !supplement.includes("全局复盘")) throw Error("Incomplete review policy");
    `);
    execFileSync(process.execPath, ["--experimental-strip-types", file], { cwd, timeout: 10000 });
    execFileSync(process.execPath, [fileURLToPath(import.meta.resolve("typescript/bin/tsc")),
      "--noEmit", "--strict", "--target", "es2022", "--module", "nodenext", file], { cwd, timeout: 60000 });
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});
