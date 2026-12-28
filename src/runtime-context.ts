import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { ContextComposer } from "./context-composer.ts";
import { formatHerdrAgentIdentityContext, type HerdrAgentIdentityProvider } from "./herdr-agent-identity-context.ts";
import type { MishuSessionContext } from "./plugin.ts";

export interface MishuRuntimeContextOptions {
  identity: HerdrAgentIdentityProvider;
  composer?: ContextComposer;
  loadRole?(ctx?: MishuSessionContext): Promise<string | undefined> | string | undefined;
  loadMemory?(ctx?: MishuSessionContext): Promise<string | undefined> | string | undefined;
  loadHistory?(ctx?: MishuSessionContext): Promise<string | undefined> | string | undefined;
  loadDirectory?(ctx?: MishuSessionContext): Promise<string | undefined> | string | undefined;
}

function section(source: string, content: string | undefined) {
  return content === undefined ? undefined : { source, trust: "untrusted" as const, content };
}

/** Owns the single bounded context seam used by the default Mishu runtime. */
export function registerMishuRuntimeContext(pi: ExtensionAPI, options: MishuRuntimeContextOptions): void {
  const composer = options.composer ?? new ContextComposer({
    maxChars: 48_000,
    sourceBudgets: { identity: 512, role: 10_000, memory: 12_000, history: 16_000, directory: 7_000 },
  });
  let ctx: MishuSessionContext | undefined;
  let role: Promise<string | undefined> = Promise.resolve(undefined);
  let memory: Promise<string | undefined> = Promise.resolve(undefined);
  let history: Promise<string | undefined> = Promise.resolve(undefined);

  pi.on("session_start", (_event, sessionContext) => {
    ctx = sessionContext as MishuSessionContext | undefined;
    role = Promise.resolve(options.loadRole?.(ctx));
    memory = Promise.resolve(options.loadMemory?.(ctx));
    history = Promise.resolve(options.loadHistory?.(ctx));
  });

  pi.on("before_agent_start", async (event) => {
    const identity = options.identity.current();
    if (identity === undefined) throw new Error("Herdr Agent runtime identity has not been claimed");
    const [roleContent, memoryContent, historyContent, directoryContent] = await Promise.all([
      role,
      memory,
      history,
      Promise.resolve(options.loadDirectory?.(ctx)),
    ]);
    const sections = [
      { source: "identity", trust: "trusted" as const, content: formatHerdrAgentIdentityContext(identity) },
      section("role", roleContent),
      section("memory", memoryContent),
      section("history", historyContent),
      section("directory", directoryContent),
    ].filter((item): item is NonNullable<typeof item> => item !== undefined);
    return { systemPrompt: composer.compose(event.systemPrompt, sections).systemPrompt };
  });
}
