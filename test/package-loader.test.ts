import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { validateToolCall } from "@earendil-works/pi-ai";

const packageRoot = dirname(dirname(fileURLToPath(import.meta.url)));

async function realPiLoader(): Promise<{
  discoverAndLoadExtensions(
    configuredPaths: string[],
    cwd: string,
    agentDir?: string,
  ): Promise<{
    extensions: Array<{
      path: string;
      tools: Map<string, unknown>;
      handlers: Map<string, Array<(...args: unknown[]) => unknown>>;
    }>;
    errors: Array<{ path: string; error: string }>;
  }>;
}> {
  const piEntry = fileURLToPath(import.meta.resolve("@earendil-works/pi-coding-agent"));
  const loaderPath = join(dirname(piEntry), "core", "extensions", "loader.js");
  return import(pathToFileURL(loaderPath).href);
}

test("package manifest declares the default Pi extension entry", async () => {
  const manifest = JSON.parse(await readFile(join(packageRoot, "package.json"), "utf8")) as {
    pi?: { extensions?: unknown };
  };

  assert.deepEqual(manifest.pi?.extensions, ["./src/coffee.ts"]);
});

test("Coffee protocol 1 exposes only the read-only progress tool through the actual Pi package", async () => {
  const agentDir = await mkdtemp(join(tmpdir(), "mishu-progress-loader-"));
  const previous = process.env.PI_COFFEE_MISHU_PROTOCOL;
  process.env.PI_COFFEE_MISHU_PROTOCOL = "1";
  try {
    const loader = await realPiLoader();
    const result = await loader.discoverAndLoadExtensions([packageRoot], packageRoot, agentDir);
    assert.deepEqual(result.errors, []);
    assert.equal(result.extensions.length, 1);
    const extension = result.extensions[0]!;
    assert.deepEqual([...extension.tools.keys()], ["mishu"]);
    const { definition } = extension.tools.get("mishu") as { definition: { name: string; parameters: object } };
    const validate = (args: Record<string, string>) => validateToolCall([definition] as never, {
      type: "toolCall", id: "read-only", name: "mishu", arguments: args,
    });
    assert.deepEqual(validate({ action: "progress" }), { action: "progress" });
    assert.throws(() => validate({ action: "send" }));
    assert.throws(() => validate({ action: "memory" }));
    assert.throws(() => validate({ action: "setup" }));
  } finally {
    if (previous === undefined) delete process.env.PI_COFFEE_MISHU_PROTOCOL;
    else process.env.PI_COFFEE_MISHU_PROTOCOL = previous;
    await rm(agentDir, { recursive: true, force: true });
  }
});

test("development uses the reproducible official Pi 1.6.0 package", async () => {
  const manifest = JSON.parse(await readFile(join(packageRoot, "package.json"), "utf8")) as {
    devDependencies?: Record<string, string>;
  };

  assert.equal(manifest.devDependencies?.["@earendil-works/pi-coding-agent"], "1.6.0");
});

test("package publication is restricted to the source allowlist", async () => {
  const manifest = JSON.parse(await readFile(join(packageRoot, "package.json"), "utf8")) as {
    files?: unknown;
  };

  assert.deepEqual(manifest.files, [
    "src", "dist/core.js", "dist/core.d.ts",
    "dist/handoff.js", "dist/handoff.d.ts",
    "dist/assignment-goal.js", "dist/assignment-goal.d.ts",
    "dist/roster-add.js", "dist/roster-add.d.ts",
    "dist/task-memory.js", "dist/task-memory.d.ts",
    "dist/wechat-window.js", "dist/wechat-window.d.ts",
    "dist/watchdog.js", "dist/watchdog.d.ts",
    "dist/watch-conditions.js", "dist/watch-conditions.d.ts",
    "dist/intervention.js", "dist/intervention.d.ts",
    "dist/expression.js", "dist/expression.d.ts",
    "dist/inquiry.js", "dist/inquiry.d.ts",
    "dist/survey.js", "dist/survey.d.ts",
    "dist/progress-context.js", "dist/progress-context.d.ts",
    "README.md", "LICENSE", "CHANGELOG.md", "docs/integration.md", "docs/legacy-herdr-readme.md",
    "docs/source-ownership.md", "docs/coffee-secretary-spec.md", "docs/secretary-experience.md",
    "docs/research/deepseek-bot-mishu-20261011.md",
  ]);
});

test("preserved legacy entry exports its Pi extension and P0-P4 public seams", async () => {
  const entry = await import("../src/index.ts");
  assert.equal(typeof entry.default, "function");
  assert.equal(typeof entry.ContinuityManager, "function");
  assert.equal(typeof entry.AgentRecoveryManager, "function");
  assert.equal(typeof entry.FileAgentMessageBus, "function");
  assert.equal(typeof entry.MishuContinuityCoordinator, "function");
});

test("Pi 1.6.0 loads the preserved legacy entry with delegation and Herdr coordination", async () => {
  const agentDir = await mkdtemp(join(tmpdir(), "mishu-pi-loader-"));
  const previousHerdrEnv = process.env.HERDR_ENV;
  const previousWatchdog = process.env.PICODE_HERDR_WATCHDOG;
  process.env.PICODE_HERDR_WATCHDOG = "0";
  const previousHerdrPaneId = process.env.HERDR_PANE_ID;
  const previousHerdrWorkspaceId = process.env.HERDR_WORKSPACE_ID;
  const previousStateDir = process.env.PICODE_MISHU_STATE_DIR;
  process.env.HERDR_ENV = "1";
  process.env.HERDR_PANE_ID = "wA:p1";
  process.env.HERDR_WORKSPACE_ID = "wA";
  process.env.PICODE_MISHU_STATE_DIR = agentDir;
  try {
    const piEntry = fileURLToPath(import.meta.resolve("@earendil-works/pi-coding-agent"));
    const piManifest = JSON.parse(await readFile(join(dirname(piEntry), "..", "package.json"), "utf8")) as { version?: string };
    assert.equal(piManifest.version, "1.6.0");

    const loader = await realPiLoader();
    const result = await loader.discoverAndLoadExtensions([join(packageRoot, "src", "index.ts")], packageRoot, agentDir);

    assert.deepEqual(result.errors, []);
    assert.equal(result.extensions.length, 1);
    assert.equal(result.extensions[0]?.path, join(packageRoot, "src", "index.ts"));
    const extension = result.extensions[0];
    assert.equal(extension?.tools.has("mishu_delegate"), true);
    assert.equal(extension?.tools.has("mishu_message"), true);
    assert.equal(extension?.tools.has("herdr_supervisor"), true);
    assert.equal(extension?.handlers.has("session_start"), true);
    assert.equal(extension?.handlers.has("session_shutdown"), true);
    assert.equal(extension?.handlers.has("context"), false, "runtime identity and recovery use one bounded system-prompt seam");
    assert.equal(extension?.handlers.has("before_agent_start"), true, "identity, role, memo, history, and directory must participate in every system prompt");
    assert.equal((extension?.handlers.get("before_agent_start") ?? []).length, 1, "the default runtime must compose context through one budgeted handler");

    const registration = extension?.tools.get("mishu_delegate") as {
      definition?: {
        name: string;
        promptSnippet?: string;
        promptGuidelines?: string[];
        parameters: object;
        execute(toolCallId: string, params: unknown): Promise<{ details?: { records?: unknown[] } }>;
      };
    } | undefined;
    const tool = registration?.definition;
    assert.ok(tool, "the real Pi loader must expose the registered tool definition");
    assert.equal(typeof tool.promptSnippet, "string");
    assert.equal(Array.isArray(tool.promptGuidelines), true);
    const schema = tool.parameters as {
      properties?: Record<string, { enum?: unknown[] }>;
      required?: unknown[];
    };
    assert.deepEqual(Object.keys(schema.properties ?? {}).sort(), ["action", "authorizationRef", "coordinationId", "delegationId", "message", "role", "task"]);
    assert.deepEqual(schema.required, ["action"]);
    assert.deepEqual(schema.properties?.action?.enum, ["dispatch", "status", "list", "inspect", "retry", "steer", "stop", "clear"]);
    assert.deepEqual(schema.properties?.role?.enum, ["secretary-2", "secretary-3", "monitor", "researcher"]);
    const params = validateToolCall([tool] as never, {
      type: "toolCall",
      id: "loader-call-1",
      name: "mishu_delegate",
      arguments: { action: "status" },
    });
    const sessionContext = { sessionManager: { getSessionId: () => "package-loader-session", getSessionFile: () => join(agentDir, "package-loader-session.jsonl") } };
    for (const handler of extension?.handlers.get("session_start") ?? []) await handler({ type: "session_start" }, sessionContext);
    const called = await tool.execute("loader-call-1", params);
    assert.deepEqual(called.details?.records, []);
    for (const handler of extension?.handlers.get("session_shutdown") ?? []) await handler({ type: "session_shutdown" }, {});
  } finally {
    if (previousWatchdog === undefined) delete process.env.PICODE_HERDR_WATCHDOG;
    else process.env.PICODE_HERDR_WATCHDOG = previousWatchdog;
    if (previousHerdrEnv === undefined) delete process.env.HERDR_ENV;
    else process.env.HERDR_ENV = previousHerdrEnv;
    if (previousHerdrPaneId === undefined) delete process.env.HERDR_PANE_ID;
    else process.env.HERDR_PANE_ID = previousHerdrPaneId;
    if (previousHerdrWorkspaceId === undefined) delete process.env.HERDR_WORKSPACE_ID;
    else process.env.HERDR_WORKSPACE_ID = previousHerdrWorkspaceId;
    if (previousStateDir === undefined) delete process.env.PICODE_MISHU_STATE_DIR;
    else process.env.PICODE_MISHU_STATE_DIR = previousStateDir;
    await rm(agentDir, { recursive: true, force: true });
  }
});


test("Pi 1.6.0 loads the Coffee package without legacy Herdr or watchdog registrations", async () => {
  const agentDir = await mkdtemp(join(tmpdir(), "coffee-mishu-loader-"));
  try {
    const loader = await realPiLoader();
    const result = await loader.discoverAndLoadExtensions([packageRoot], packageRoot, agentDir);
    assert.deepEqual(result.errors, []);
    assert.equal(result.extensions.length, 1);
    const extension = result.extensions[0];
    assert.equal(extension?.path, join(packageRoot, "src", "coffee.ts"));
    assert.deepEqual([...extension!.tools.keys()], ["mishu"]);
    assert.deepEqual([...extension!.handlers.keys()].sort(), ["agent_before_settle", "before_agent_start", "before_provider_request", "context", "input"]);
  } finally { await rm(agentDir, { recursive: true, force: true }); }
});
