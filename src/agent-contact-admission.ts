import { realpath } from "node:fs/promises";
import { isAbsolute, relative } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import {
  isDevelopmentAgentRole,
  verifyAgentAuthorizationEvidence,
  type AgentAuthorizationEvidenceVerifier,
  type AgentContactMode,
} from "./agent-contact-envelope.ts";
import { DEFAULT_HERDR_ROLE_REGISTRY, type HerdrAgentRuntimeIdentity } from "./herdr-agent-identity.ts";
import type { MishuSessionContext } from "./plugin.ts";

export interface AgentContactAdmissionIdentity {
  current(): HerdrAgentRuntimeIdentity | undefined;
  isCurrent(identity: HerdrAgentRuntimeIdentity): Promise<boolean>;
}

export interface AgentContactAdmissionOptions {
  identity: AgentContactAdmissionIdentity;
  canonicalize?: (path: string) => Promise<string>;
  authorizationVerifier?: AgentAuthorizationEvidenceVerifier;
  /** Programmatic release seam only; production defaults remain in Dispatch Quarantine. */
  dispatchReleased?: boolean;
}

interface ContactHeader {
  mode: AgentContactMode;
  authorizationRef?: string;
  body: string;
}

function textContent(content: unknown): string | undefined {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return undefined;
  const text = content
    .filter((item): item is { type: "text"; text: string } => typeof item === "object" && item !== null && (item as { type?: unknown }).type === "text" && typeof (item as { text?: unknown }).text === "string")
    .map((item) => item.text)
    .join("\n");
  return text === "" ? undefined : text;
}

function latestUserText(ctx: MishuSessionContext | undefined): string | undefined {
  const entries = ctx?.sessionManager?.getBranch?.() ?? ctx?.sessionManager?.getEntries?.() ?? [];
  for (const raw of [...entries].reverse()) {
    const message = (raw as { message?: { role?: string; content?: unknown } }).message;
    if (message?.role !== "user") continue;
    const text = textContent(message.content);
    if (text !== undefined) return text.trim();
  }
  return undefined;
}

function parseHeader(value: string): ContactHeader | undefined {
  const information = /^\[仅信息通知\]\s*\n([\s\S]*)$/u.exec(value);
  if (information !== null) return { mode: "information-only", body: information[1]!.trim() };
  const execution = /^\[授权执行 ref=([^\]\r\n]+)\]\s*\n([\s\S]*)$/u.exec(value);
  if (execution !== null) return { mode: "authorized-execution", authorizationRef: execution[1]!.trim(), body: execution[2]!.trim() };
  return undefined;
}

function inputText(event: unknown, ctx: MishuSessionContext | undefined): string | undefined {
  if (typeof event === "object" && event !== null && typeof (event as { text?: unknown }).text === "string") {
    return (event as { text: string }).text.trim();
  }
  return latestUserText(ctx);
}

function outside(root: string, candidate: string): boolean {
  const nested = relative(root, candidate);
  return nested.startsWith("..") || isAbsolute(nested);
}

/** Receiver-side fail-closed admission for Herdr contact headers before a model turn begins. */
export function registerAgentContactAdmission(pi: ExtensionAPI, options: AgentContactAdmissionOptions): void {
  let ctx: MishuSessionContext | undefined;
  const canonicalize = options.canonicalize ?? realpath;
  pi.on("session_start", (_event, sessionContext) => { ctx = sessionContext as MishuSessionContext | undefined; });
  pi.on("input", async (event, sessionContext) => {
    const activeContext = sessionContext as MishuSessionContext | undefined ?? ctx;
    const text = inputText(event, activeContext);
    if (text === undefined) return;
    const header = parseHeader(text);
    if (header === undefined) return;
    const current = options.identity.current();
    if (current === undefined || !await options.identity.isCurrent(current)) throw new Error("Agent contact receiver identity is stale");
    const profile = DEFAULT_HERDR_ROLE_REGISTRY.resolve(current.workspaceId, current.paneId);
    if (profile.role !== current.role) throw new Error("Agent contact receiver Role/Location mismatch");
    const sessionId = activeContext?.sessionManager?.getSessionId?.();
    if (sessionId !== undefined && sessionId !== current.sessionId) throw new Error("Agent contact receiver Pi Session mismatch");
    if (current.projectScope !== undefined) {
      const scope = await canonicalize(current.projectScope);
      const cwd = await canonicalize(activeContext?.cwd ?? process.cwd());
      if (outside(scope, cwd)) throw new Error("Agent contact receiver CWD is outside its canonical Project Scope");
    }
    if (header.mode === "authorized-execution") {
      if (isDevelopmentAgentRole(current.role) && options.dispatchReleased !== true) {
        throw new Error("Dispatch Quarantine rejects authorized execution before receiver model admission");
      }
      await verifyAgentAuthorizationEvidence(
        header.authorizationRef!,
        current,
        header.body,
        canonicalize,
        options.authorizationVerifier,
      );
    }
  });
}
