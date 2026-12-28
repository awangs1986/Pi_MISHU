import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import test from "node:test";

// Full native RPC and provider transport: no paid model or existing user data.
for (const pluginFirst of [false, true]) for (const [stalls, execution, progress] of [[false, false], [true, false], ["repeat", false], [false, true], [false, false, true], [false, false, "isolation"]] as const) test(`real Pi Chat executes opted-in MISHU${progress ? " progress" : ""}${progress === "isolation" ? " lookup isolation" : ""} (${pluginFirst ? "plugin first" : "Harness first"}${execution ? ", direct execution instruction" : ""}${stalls === "repeat" ? ", repeated announcement" : stalls ? ", announcement without action" : ""})`, { timeout: progress === "isolation" ? 60000 : 30000 }, async () => {
  const root = await mkdtemp(join(tmpdir(), "coffee-mishu-rpc-"));
  const agentDir = join(root, "agent"), cwd = join(root, "workspace");
  await mkdir(agentDir); await mkdir(cwd);
  const requests: any[] = [], deliveries: any[] = [], frames: any[] = [], dialogs: string[] = [];
  const target = { id: "isolated-target", binding: "isolated-native-binding", title: "Test target", engine: "codex" };
  const question = "Test target 进展如何？";
  const second = { ...target, id: "second", title: "Second" };
  let directory = [target,second];
  let failure = "";
  const calls: unknown[] = [];
  let revision = 1, calledRevision = 0;
  let selectedTarget = target, progressMarker = "DEPLOYMENT_PROGRESS_73";
  let enabled = false, selected = true, unavailable = false, announced = false;
  const gateway = createServer(async (req, res) => {
    let text = ""; for await (const chunk of req) text += chunk;
    const data = JSON.parse(text);
    assert.equal(req.headers.authorization, "Bearer synthetic-capability");
    res.setHeader("content-type", "application/json");
    if (unavailable) { res.writeHead(503); return void res.end("{}"); }
    if (progress) {
      if (data.action === "status") {
        assert.deepEqual(data, { action: "status", schemaVersion: 1 });
        return void res.end(JSON.stringify({
          schemaVersion: 1, selected, enabled, revision, targets: selected && enabled ?
            (progress === "isolation" ? directory : [selectedTarget]) : [],
          memory: { enabled: true, text: "NEVER_LOAD_PRIVATE_NOTE" }, manager: { version: 1, digest: "NEVER_WATCH" },
        }));
      }
      calls.push(data);
      if (progress === "isolation" && data.question !== question) {
        if (failure === "timeout") return; // Let the actual loopback client time out.
        if (failure === "malformed") return void res.end("INVALID_HOST_RESPONSE");
        res.writeHead(409);
        return void res.end("{}");
      }
      if (data.action === "assignment") return void res.end(JSON.stringify({
        schemaVersion: 1, revision, id: selectedTarget.id, state: "settled", nativeConfirmed: true,
        nativeRunId: "SECRET_TURN_ID", targetBinding: "SECRET_TARGET_BINDING",
      }));
      return void res.end(JSON.stringify({
        schemaVersion: 1, revision, target: selectedTarget,
        entries: [{role: "assistant", text: progressMarker, at: "2026-12-24T03:14:00Z"}],
      }));
    }
    if (data.action === "directory") return void res.end(JSON.stringify({ conversations: [target] }));
    if (data.action === "setup") { assert.deepEqual(data.targets, [{ id: target.id, binding: target.binding }]); enabled = true; }
    if (data.action === "disable") enabled = false;
    if (data.action === "send") { deliveries.push(data); return void res.end(JSON.stringify({ messageId: data.messageId, state: "accepted" })); }
    res.end(JSON.stringify({ selected, enabled, allowInstructions: execution, targets: enabled ? [target] : [] }));
  });
  const provider = createServer(async (req, res) => {
    let text = ""; for await (const chunk of req) text += chunk;
    const data = JSON.parse(text); requests.push(data);
    const hasToolResult = data.messages.some((message: any) => message.role === "tool" && message.tool_call_id === "mishu-send");
    const announce = enabled && stalls && (!announced || stalls === "repeat");
    if (announce) announced = true;
    const callTool = enabled && !announce && (progress
      ? calledRevision !== revision && JSON.stringify(data.messages).includes(progressMarker)
      : !hasToolResult);
    if (callTool) calledRevision = revision;
    // A real assistant repeats the verified fact in its final answer.
    // The next request must not recover it from the visible transcript.
    const answer = progress && data.messages.some((message: any) =>
      message.role === "tool" && JSON.stringify(message).includes(progressMarker))
      ? "核对进展 " + progressMarker
      : progress === "isolation" && JSON.stringify(data.messages).includes("核对进展 " + progressMarker)
        ? "补充说明 " + progressMarker : "MISHU_RPC_OK";
    res.writeHead(200, { "content-type": "text/event-stream" });
    for (const choice of [
      { index: 0, delta: callTool ? { role: "assistant", tool_calls: [{ index: 0, id: "mishu-send", type: "function", function: { name: "mishu", arguments: JSON.stringify(progress ? { action: "progress" } : { action: "send", targetId: target.id, binding: target.binding, messageId: "rpc-message", kind: execution ? "authorized-execution" : "information-only", text: execution ? "Diagnose the synthetic button problem" : "Synthetic status notification", ...(execution ? { authorizationQuote: "current user explicitly requested diagnosis" } : {}) }) } }] } : { role: "assistant", content: announce ? "我先帮你联系选中的对话，问问情况。" : answer }, finish_reason: null },
      { index: 0, delta: {}, finish_reason: callTool ? "tool_calls" : "stop" },
    ]) res.write(`data: ${JSON.stringify({ id: "fixture", object: "chat.completion.chunk", created: 1, model: "fixture", choices: [choice] })}\n\n`);
    res.end("data: [DONE]\n\n");
  });
  await Promise.all([new Promise<void>(r => gateway.listen(0, "127.0.0.1", r)), new Promise<void>(r => provider.listen(0, "127.0.0.1", r))]);
  const providerAddress = provider.address(), gatewayAddress = gateway.address();
  assert.ok(providerAddress && typeof providerAddress !== "string" && gatewayAddress && typeof gatewayAddress !== "string");
  await writeFile(join(agentDir, "models.json"), JSON.stringify({ providers: { fixture: { baseUrl: `http://127.0.0.1:${providerAddress.port}/v1`, api: "openai-completions", apiKey: "synthetic", models: [{ id: "fixture", name: "fixture", reasoning: false, input: ["text"], contextWindow: 100000, maxTokens: 4096 }] } } }));
  await writeFile(join(agentDir, "settings.json"), JSON.stringify({ compaction: { enabled: false }, retry: { enabled: false } }));
  const piRoot = dirname(dirname(fileURLToPath(import.meta.resolve("@earendil-works/pi-coding-agent"))));
  const harnessRoot = process.env.PI_COFFEE_TEST_HARNESS_ROOT ?? dirname(fileURLToPath(import.meta.resolve("pi-coffee-harness/package.json")));
  const coffee = process.env.PI_COFFEE_TEST_PLUGIN_ROOT ?? fileURLToPath(new URL("../src/coffee.ts", import.meta.url));
  const child = spawn(process.execPath, [join(piRoot, "dist", "cli.js"), "--mode", "rpc", "--offline", "--no-extensions", "--no-skills", "--no-prompt-templates", "--provider", "fixture", "--model", "fixture", "--session-dir", join(root, "sessions"), ...(pluginFirst ? ["-e", coffee, "-e", join(harnessRoot, "dist", "harness", "extension.js")] : ["-e", join(harnessRoot, "dist", "harness", "extension.js"), "-e", coffee])], {
    cwd, env: { ...process.env, ...(progress ? { PI_COFFEE_MISHU_PROTOCOL: "1" } : {}), PI_CODING_AGENT_DIR: agentDir, PI_OFFLINE: "1", PI_COFFEE_INITIAL_MODE: "chat", PI_COFFEE_CAPABILITY_SETTINGS: "0", PI_COFFEE_MISHU_URL: `http://127.0.0.1:${gatewayAddress.port}/api/mishu/runtime`, PI_COFFEE_MISHU_TOKEN: "synthetic-capability" }, stdio: ["pipe", "pipe", "pipe"],
  });
  let stderr = ""; child.stderr.on("data", chunk => { stderr += chunk; });
  let targetChosen = false;
  const send = (value: unknown) => child.stdin.write(`${JSON.stringify(value)}\n`);
  createInterface({ input: child.stdout }).on("line", line => {
    let frame: any; try { frame = JSON.parse(line); } catch { return; } frames.push(frame);
    if (frame.type !== "extension_ui_request") return;
    if (frame.method === "select") {
      dialogs.push(frame.title);
      const options: string[] = frame.options;
      const value = options.find(option => option.startsWith(execution ? "允许授权执行" : "仅信息")) ?? (targetChosen ? options.find(option => option.startsWith("完成")) : options.find(option => option.includes(target.id)));
      targetChosen = true;
      assert.ok(value, `Unexpected UI: ${JSON.stringify(frame)}`);
      send({ type: "extension_ui_response", id: frame.id, value });
    } else if (frame.method === "confirm") { dialogs.push(frame.title); send({ type: "extension_ui_response", id: frame.id, confirmed: true }); }
  });
  async function waitFor(predicate: () => boolean) {
    const deadline = Date.now() + (failure === "timeout" ? 22000 : 10000);
    while (!predicate()) {
      if (Date.now() > deadline || child.exitCode !== null) throw new Error(`RPC wait failed: ${stderr}\n${JSON.stringify(frames.slice(-15))}`);
      await new Promise(r => setTimeout(r, 20));
    }
  }
  async function prompt(id: string, message: string) {
    const count = frames.filter(frame => frame.type === "agent_settled").length;
    send({ type: "prompt", id, message });
    await waitFor(() => frames.some(frame => frame.type === "response" && frame.id === id));
    assert.equal(frames.find(frame => frame.type === "response" && frame.id === id).success, true);
    if (!message.startsWith("/")) await waitFor(() => frames.filter(frame => frame.type === "agent_settled").length > count);
  }
  try {
    send({ type: "get_state", id: "ready" }); await waitFor(() => frames.some(frame => frame.type === "response" && frame.id === "ready"));
    if (progress === "isolation") {
      enabled = true;
      await prompt("hello","Hello.");
      for (const mode of ["denied","ambiguous","unknown","malformed","rebound","revoked","timeout"]) {
        failure = mode;
        directory = mode === "ambiguous" ? [target,second,{...second,id:"twin"}] : [target,second];
        calledRevision = 0;
        const before = calls.length;
        await prompt("a-"+mode,question);
        await prompt("more-"+mode,"具体说说下一步。");
        assert.deepEqual(calls.slice(before),[{action:"progress",schemaVersion:1,question}]);
        assert.match(JSON.stringify(requests.at(-1).messages),/核对进展 DEPLOYMENT_PROGRESS_73/);
        const offset = requests.length;
        // Rebinding drops the old native member even without a roster edit.
        if (mode === "rebound") directory = [second];
        if (mode === "revoked") revision++;
        const next = mode === "rebound" || mode === "revoked" ? "还有什么？" :
          mode === "unknown" ? "Unknown 进度如何？" : "Second 进度如何？";
        await prompt("b-"+mode,next);
        await prompt("later-"+mode,"再展开一点。");
        assert.deepEqual(calls.slice(before+1),["denied","timeout","malformed"].includes(mode)
          ? [{action:"progress",schemaVersion:1,question:next}] : []);
        assert.equal(requests.length-offset,2);
        assert.ok(JSON.stringify(requests[offset].messages).includes(next));
        for (const request of requests.slice(offset)) {
          const input = JSON.stringify(request.messages);
          assert.doesNotMatch(input,/Test target|DEPLOYMENT_PROGRESS_73|具体说说下一步|INVALID_HOST_RESPONSE/,mode);
          assert.match(input,/Hello\./);
          assert.ok(!request.tools.some((tool:any)=>tool.function?.name==="mishu"));
        }
      }
      send({type:"get_messages",id:"history"});
      await waitFor(()=>frames.some(frame=>frame.type==="response" && frame.id==="history"));
      const history = JSON.stringify(frames.find(frame=>frame.type==="response" && frame.id==="history").data);
      assert.match(history,/核对进展 DEPLOYMENT_PROGRESS_73/);
      assert.match(history,/补充说明 DEPLOYMENT_PROGRESS_73/);
      assert.equal(frames.some(frame=>frame.type==="extension_error"),false);
      return;
    }
    if (progress) {
      enabled = true;
      await prompt("idle", "Hello.");
      assert.deepEqual(calls, []);
      await prompt("progress", question);
      assert.deepEqual(calls, [{ action: "progress", schemaVersion: 1, question }]);
      assert.match(JSON.stringify(requests[1].messages), /DEPLOYMENT_PROGRESS_73/);
      assert.equal(requests[1].model, "fixture");
      assert.deepEqual(requests[1].tools.find((tool: any) => tool.function.name === "mishu").function.parameters.properties.action.enum, ["progress"]);
      assert.ok(requests.at(-1).messages.some((message: any) => message.role === "tool" && JSON.stringify(message).includes("DEPLOYMENT_PROGRESS_73")));
      assert.ok(frames.some(frame => frame.type === "message_end" && frame.message?.role === "assistant" &&
        JSON.stringify(frame.message).includes("核对进展 DEPLOYMENT_PROGRESS_73")));
      // Revoke A, select B and have the provider reuse the same tool call ID.
      const startB = requests.length;
      selectedTarget = { ...target, id: "replacement-target", title: "Replacement" };
      revision++;
      progressMarker = "REPLACEMENT_PROGRESS_42";
      await prompt("progress-b", "Replacement 进展如何？");
      assert.deepEqual(calls.slice(1), [{ action: "progress", schemaVersion: 1, question: "Replacement 进展如何？" }]);
      assert.ok(requests.at(-1).messages.some((message: any) => message.role === "tool" &&
        message.tool_call_id === "mishu-send" && JSON.stringify(message).includes("REPLACEMENT_PROGRESS_42")));
      assert.equal(JSON.stringify(requests.slice(startB)).includes("DEPLOYMENT_PROGRESS_73"), false,
        "reusing a provider tool call ID must not reveal A's revoked evidence during the B query");
      assert.doesNotMatch(JSON.stringify(requests), /synthetic-capability|isolated-native-binding|NEVER_LOAD_PRIVATE_NOTE|NEVER_WATCH/);
      selected = false;
      await prompt("revoked", "Replacement 进展如何？");
      assert.equal(calls.length, 2);
      assert.equal(requests.at(-1).tools.some((tool: any) => tool.function?.name === "mishu"), false);
      assert.doesNotMatch(JSON.stringify(requests.at(-1).messages), /你是 MISHU|DEPLOYMENT_PROGRESS_73|REPLACEMENT_PROGRESS_42/);
      selected = true;
      const instruction = "派工给Replacement：只核对接口文档";
      await prompt("dispatch", instruction);
      assert.deepEqual(calls.slice(2), [{action: "assignment", schemaVersion: 1, question: instruction}]);
      assert.match(JSON.stringify(requests.at(-1).messages), /已核对原生接收凭证/);
      assert.doesNotMatch(JSON.stringify(requests), /SECRET_TURN_ID|SECRET_TARGET_BINDING|synthetic-capability/);
      assert.equal(requests.at(-1).tools.some((tool: any) => tool.function?.name === "mishu"), false);
      await prompt("notification", "Replacement 完成后通知我");
      assert.equal(calls.length, 3);
      assert.doesNotMatch(JSON.stringify(requests.at(-1).messages), /已核对原生接收凭证/);
      assert.equal(frames.some(frame => frame.type === "extension_error"), false);
      return;
    }
    await prompt("disabled", "Reply with the test marker.");
    assert.equal(requests.length, 1);
    assert.match(JSON.stringify(requests[0].messages), /你是 MISHU/, "selected Chat must know its MISHU identity even before coordination is enabled");
    assert.match(JSON.stringify(requests[0].messages), /亲切、细心、可靠/, "selected MISHU must receive its original secretary personality, not just identity and access rules");
    assert.match(JSON.stringify(requests[0].messages), /老板/, "original default form of address reaches the actual model request");
    assert.match(JSON.stringify(requests[0].messages), /尚未启用/, "unconfigured Chat must explain setup without claiming coordination access");
    assert.equal(requests[0].tools.some((tool: any) => tool.function?.name === "mishu"), false);
    await prompt("setup", "/mishu-setup");
    assert.equal(enabled, true); assert.equal(dialogs.length, 4);
    await prompt("send", execution ? "让已选项目负责人诊断按钮问题；使用已有测试环境。" : "Send the selected conversation an information-only synthetic status update.");
    assert.match(JSON.stringify(requests[1].messages), /你是 MISHU/, "enabled identity must survive Harness Chat filtering");
    assert.match(JSON.stringify(requests[1].messages), /协调已启用/, "identity must reflect the actual confirmed setup");
    assert.match(JSON.stringify(requests[1].messages), /亲切、细心、可靠/);
    assert.match(JSON.stringify(requests[1].messages), /最新偏好为准/, "a saved default address cannot override the user's latest preference");
    const enabledContext = JSON.stringify(requests[1].messages);
    assert.match(enabledContext, /明确要求.*(?:诊断|测试|修复).*已是.*授权/, "direct task instructions must reach the model as authorization, not a demand for another confirmation phrase");
    assert.match(enabledContext, /同一任务.*持续有效/, "authorization continuity must survive follow-up turns within the same scope");
    assert.match(enabledContext, /原生权限/, "autonomy cannot bypass target native permission questions");
    assert.match(requests[1].tools.find((tool: any) => tool.function?.name === "mishu").function.description, /do not require another confirmation/i);
    assert.ok(requests[1].tools.some((tool: any) => tool.function?.name === "mishu"), "schema survives actual Harness filtering");
    if (stalls === "repeat") {
      assert.equal(deliveries.length, 0);
      assert.equal(requests.length, 3, "only one extra provider request is permitted before stable settlement");
      assert.ok(frames.some(frame => frame.type === "extension_ui_request" && frame.method === "notify" && frame.message?.includes("尚未完成")));
    } else {
      assert.equal(deliveries.length, 1, "the announced contact must actually be delivered before stable settlement");
      assert.equal(deliveries[0].kind, execution ? "authorized-execution" : "information-only");
      if (execution) assert.equal(deliveries[0].authorizationRef, "current user explicitly requested diagnosis");
      assert.match(JSON.stringify(requests.at(-1).messages), /accepted/);
    }
    assert.equal(frames.some(frame => frame.type === "extension_error"), false);
    await prompt("disable", "/mishu-disable");
    await prompt("after-disable", "Reply with the test marker again.");
    assert.match(JSON.stringify(requests.at(-1).messages), /尚未启用/);
    assert.match(JSON.stringify(requests.at(-1).messages), /亲切、细心、可靠/, "disabling coordination preserves the selected secretary personality");
    assert.doesNotMatch(JSON.stringify(requests.at(-1).messages), /协调已启用/, "old enabled identity must not accumulate in conversation history");
    assert.equal(requests.at(-1).tools.some((tool: any) => tool.function?.name === "mishu"), false);
    assert.equal(deliveries.length, stalls === "repeat" ? 0 : 1);
    unavailable = true;
    await prompt("host-unavailable", "What is your current coordination status?");
    assert.match(JSON.stringify(requests.at(-1).messages), /暂时无法核实协调状态/);
    assert.doesNotMatch(JSON.stringify(requests.at(-1).messages), /协调已启用/);
    assert.equal(requests.at(-1).tools.some((tool: any) => tool.function?.name === "mishu"), false);
    unavailable = false; selected = false;
    await prompt("unselected", "Reply with the test marker again.");
    assert.doesNotMatch(JSON.stringify(requests.at(-1).messages), /你是 MISHU/, "unselected ordinary Chat receives no plugin identity");
    assert.equal(requests.at(-1).messages.some((message: any) => ["system", "developer"].includes(message.role)), false);
    assert.equal(requests.at(-1).tools.some((tool: any) => tool.function?.name === "mishu"), false);
    send({ type: "get_messages", id: "history" });
    await waitFor(() => frames.some(frame => frame.type === "response" && frame.id === "history"));
    const history = frames.find(frame => frame.type === "response" && frame.id === "history");
    assert.equal(history.success, true);
    assert.doesNotMatch(JSON.stringify(history.data), /pi-coffee-mishu-identity|你是 MISHU/, "transient identity is not persisted in native history");
    for (const request of requests) {
      const count = JSON.stringify(request.messages).split("你是 MISHU").length - 1;
      assert.ok(count <= 1, "identity must not accumulate across turns or tool rounds");
    }
  } finally {
    if (child.exitCode === null && child.signalCode === null) { const exited = once(child, "exit"); child.kill("SIGTERM"); await exited; }
    provider.closeAllConnections(); gateway.closeAllConnections();
    await Promise.all([new Promise<void>(r => provider.close(() => r())), new Promise<void>(r => gateway.close(() => r()))]);
    await rm(root, { recursive: true, force: true });
  }
});
