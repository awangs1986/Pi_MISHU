import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import type { HerdrAgentRuntimeIdentity } from "./herdr-agent-identity.ts";
import { RoleCapabilityPolicy } from "./role-capability-policy.ts";

export interface RuntimeIdentityProvider {
  current(): HerdrAgentRuntimeIdentity | undefined;
}

function authorizationRef(input: unknown, ctx?: unknown): string | undefined {
  if (typeof input === "object" && input !== null && !Array.isArray(input)) {
    const value = (input as Record<string, unknown>).authorizationRef;
    if (typeof value === "string" && value.trim() !== "") return value.trim();
  }
  const sessionManager = typeof ctx === "object" && ctx !== null ? (ctx as { sessionManager?: { getBranch?(): unknown[]; getEntries?(): unknown[] } }).sessionManager : undefined;
  const entries = sessionManager?.getBranch?.() ?? sessionManager?.getEntries?.() ?? [];
  for (const raw of [...entries].reverse()) {
    const message = (raw as { message?: { role?: string; content?: unknown } }).message;
    if (message?.role !== "user" || typeof message.content !== "string") continue;
    const match = /^\[授权执行 ref=([^\]\r\n]+)\]/u.exec(message.content.trim());
    return match?.[1]?.trim();
  }
  return undefined;
}

/** Enforces role capability and consequence policy in Pi before any tool executes. */
export function registerRoleCapabilityGuard(
  pi: ExtensionAPI,
  identity: RuntimeIdentityProvider,
  policy = new RoleCapabilityPolicy(),
): void {
  pi.on("tool_call", (event, ctx) => {
    const current = identity.current();
    if (current === undefined) return { block: true, reason: "Herdr Agent runtime identity has not been claimed" };
    const evaluation = policy.evaluate({
      identity: current,
      toolName: event.toolName,
      arguments: event.input,
      authorizationRef: authorizationRef(event.input, ctx),
    });
    if (evaluation.decision === "allow") return;
    return { block: true, reason: evaluation.reason };
  });
}
