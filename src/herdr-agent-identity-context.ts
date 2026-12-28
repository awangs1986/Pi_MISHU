import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import {
  DEFAULT_HERDR_ROLE_REGISTRY,
  type HerdrAgentRuntimeIdentity,
  type HerdrRoleRegistry,
} from "./herdr-agent-identity.ts";

export interface HerdrAgentIdentityProvider {
  current(): HerdrAgentRuntimeIdentity | undefined;
}

export function formatHerdrAgentIdentityContext(
  identity: HerdrAgentRuntimeIdentity,
  registry: HerdrRoleRegistry = DEFAULT_HERDR_ROLE_REGISTRY,
): string {
  const profile = registry.resolve(identity.workspaceId, identity.paneId);
  if (profile.role !== identity.role) throw new Error(`Herdr Agent role registry mismatch for ${identity.workspaceId}/${identity.paneId}`);
  return `[HERDR_ID role=${identity.role} workspace=${identity.workspaceId}]\n${profile.roleInstruction}`;
}

export function registerHerdrAgentIdentityContext(
  pi: ExtensionAPI,
  identity: HerdrAgentIdentityProvider,
  registry: HerdrRoleRegistry = DEFAULT_HERDR_ROLE_REGISTRY,
): void {
  pi.on("before_agent_start", (event) => {
    const current = identity.current();
    if (current === undefined) throw new Error("Herdr Agent runtime identity has not been claimed");
    return { systemPrompt: `${event.systemPrompt}\n\n${formatHerdrAgentIdentityContext(current, registry)}` };
  });
}
