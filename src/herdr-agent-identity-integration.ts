import type { MishuConfig } from "./config.ts";
import { HmacAgentAuthorizationEvidence } from "./agent-authorization-evidence.ts";
import {
  DEFAULT_HERDR_ROLE_REGISTRY,
  FileHerdrAgentIdentityStore,
  HerdrAgentIdentityAuthority,
  type HerdrAgentRuntimeIdentity,
  type HerdrRoleRegistry,
} from "./herdr-agent-identity.ts";
import type { MishuIdentityIntegration, MishuSessionContext } from "./plugin.ts";

export interface HerdrAgentIdentityIntegration extends MishuIdentityIntegration {}

export interface HerdrAgentIdentityIntegrationOptions {
  env?: NodeJS.ProcessEnv;
  pid?: number;
  authority?: HerdrAgentIdentityAuthority;
  registry?: HerdrRoleRegistry;
  authorizationVerifier?: MishuIdentityIntegration["authorizationVerifier"];
}

function required(value: string | undefined, name: string): string {
  const normalized = value?.trim();
  if (normalized === undefined || normalized === "") throw new Error(`Herdr Agent identity requires ${name}`);
  return normalized;
}

export function createHerdrAgentIdentityIntegration(
  config: MishuConfig,
  options: HerdrAgentIdentityIntegrationOptions = {},
): HerdrAgentIdentityIntegration {
  const env = options.env ?? process.env;
  const registry = options.registry ?? DEFAULT_HERDR_ROLE_REGISTRY;
  const authority = options.authority ?? new HerdrAgentIdentityAuthority(new FileHerdrAgentIdentityStore(config.continuity.stateDir), registry);
  const pid = options.pid ?? process.pid;
  const authorizationSecret = env["PICODE_MISHU_AGENT_AUTH_SECRET"]?.trim();
  const authorizationVerifier = options.authorizationVerifier ?? (authorizationSecret === undefined || authorizationSecret === ""
    ? undefined
    : new HmacAgentAuthorizationEvidence({ secret: authorizationSecret }));
  let current: HerdrAgentRuntimeIdentity | undefined;

  return {
    async claim(ctx, previous) {
      const observedWorkspace = env["HERDR_WORKSPACE_ID"]?.trim();
      const observedPane = env["HERDR_PANE_ID"]?.trim();
      if ((observedWorkspace === undefined) !== (observedPane === undefined)) {
        throw new Error("Herdr Agent identity requires HERDR_WORKSPACE_ID and HERDR_PANE_ID together");
      }
      const binding = await authority.claim({
        workspaceId: observedWorkspace ?? "native",
        paneId: observedPane ?? "native:p1",
        sessionId: required(ctx?.sessionManager?.getSessionId?.(), "Pi Session ID"),
        ...(ctx?.sessionManager?.getSessionFile?.() === undefined ? {} : { sessionFile: ctx.sessionManager.getSessionFile!() }),
        pid,
      }, previous);
      current = binding;
      return binding;
    },
    async release(binding) {
      await authority.release(binding);
      if (current?.bindingId === binding.bindingId && current.epoch === binding.epoch) current = undefined;
    },
    isCurrent(binding) { return authority.verify(binding); },
    current() { return current; },
    resolve(workspaceId, paneId) { return authority.resolve(workspaceId, paneId); },
    ...(authorizationVerifier === undefined ? {} : { authorizationVerifier }),
  };
}
