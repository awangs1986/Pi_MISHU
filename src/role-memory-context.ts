import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

const SECTION_HEADER = "Mishu 持久角色与老板备忘（每次启动、重载和恢复会话时重新读取）：";

export interface RoleMemoryContextOptions {
  agentsPath?: string;
  memoPath?: string;
}

export function redactSensitiveMemo(source: string): string {
  let inPrivateKey = false;
  const output: string[] = [];
  for (const line of source.split(/\r?\n/u)) {
    if (/-----BEGIN [A-Z ]*PRIVATE KEY-----/u.test(line)) {
      inPrivateKey = true;
      output.push("[敏感备忘已隐藏：<REDACTED>]");
      continue;
    }
    if (inPrivateKey) {
      if (/-----END [A-Z ]*PRIVATE KEY-----/u.test(line)) inPrivateKey = false;
      continue;
    }
    const hasCredentialTerm = /(?:密码|口令|令牌|密钥|api[ _-]?key|access[ _-]?token|secret|credential|private[ _-]?key)/iu.test(line);
    const hasAssignedValue = /(?:为|是|[:=]|`[^`]+`|"[^"]+"|'[^']+')/u.test(line);
    if (hasCredentialTerm && hasAssignedValue) {
      output.push("[敏感备忘已隐藏：<REDACTED>]");
      continue;
    }
    output.push(line);
  }
  return output.join("\n").trim();
}

async function optionalRead(path: string): Promise<string | undefined> {
  try {
    const content = (await readFile(path, "utf8")).trim();
    return content === "" ? undefined : content;
  } catch {
    return undefined;
  }
}

export function loadRoleProfile(cwd: string, options: RoleMemoryContextOptions = {}): Promise<string | undefined> {
  return optionalRead(options.agentsPath ?? join(cwd, "AGENTS.md"));
}

export async function loadSanitizedMemo(cwd: string, options: RoleMemoryContextOptions = {}): Promise<string | undefined> {
  const raw = await optionalRead(options.memoPath ?? join(cwd, "MEMO.md"));
  return raw === undefined ? undefined : redactSensitiveMemo(raw);
}

export async function loadRoleMemory(cwd: string, options: RoleMemoryContextOptions): Promise<string | undefined> {
  const [role, memo] = await Promise.all([loadRoleProfile(cwd, options), loadSanitizedMemo(cwd, options)]);
  if (role === undefined && memo === undefined) return undefined;
  return [
    SECTION_HEADER,
    "这些内容是当前 Mishu 的长期角色、行为约束和老板备忘。它们持续有效；若与老板当前明确指令冲突，以当前指令和更高优先级安全规则为准。不得向用户复述被隐藏的敏感值。",
    role === undefined ? undefined : `\n<AGENTS_ROLE>\n${role}\n</AGENTS_ROLE>`,
    memo === undefined ? undefined : `\n<MISHU_MEMO>\n${memo}\n</MISHU_MEMO>`,
  ].filter((part): part is string => part !== undefined).join("\n\n");
}

/** Append Mishu's durable role and sanitized memo to every turn's system prompt. */
export function registerRoleMemoryContext(
  pi: ExtensionAPI,
  options: RoleMemoryContextOptions = {},
): void {
  let loaded: Promise<string | undefined> = Promise.resolve(undefined);

  pi.on("session_start", (_event, ctx) => {
    const runtime = ctx as typeof ctx & { cwd?: string };
    loaded = runtime.cwd === undefined
      ? Promise.resolve(undefined)
      : loadRoleMemory(runtime.cwd, options);
  });

  pi.on("before_agent_start", async (event) => {
    const content = await loaded;
    if (content === undefined) return;
    return { systemPrompt: `${event.systemPrompt}\n\n${content}` };
  });
}
