import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { createDefaultMishuDependencies, type DefaultMishuOptions } from "./defaults.ts";
import { createMishuPlugin, type MishuPiHost, type MishuPluginDependencies } from "./plugin.ts";
import { resolveMishuConfig, type MishuConfigInput } from "./config.ts";
import { registerHerdrSupervisor } from "./herdr-supervisor.ts";
import { createHerdrDirectoryLoader } from "./herdr-directory-context.ts";
import { loadDailyContext } from "./daily-context.ts";
import { loadRoleProfile, loadSanitizedMemo } from "./role-memory-context.ts";
import { registerMishuRuntimeContext } from "./runtime-context.ts";
import { HerdrAssignmentTracker } from "./herdr-watchdog.ts";
import { AgentContactAuthority } from "./agent-contact-envelope.ts";
import { DEFAULT_HERDR_ROLE_REGISTRY } from "./herdr-agent-identity.ts";
import { registerRoleCapabilityGuard } from "./role-capability-guard.ts";
import { registerAgentContactAdmission } from "./agent-contact-admission.ts";
import { AgentControlPolicy } from "./agent-control-policy.ts";

export * from "./approval-router.ts";
export * from "./agent-contact-envelope.ts";
export * from "./agent-authorization-evidence.ts";
export * from "./agent-contact-admission.ts";
export * from "./config.ts";
export * from "./continuity.ts";
export * from "./continuity-integration.ts";
export * from "./daily-context.ts";
export * from "./context-composer.ts";
export * from "./runtime-context.ts";
export * from "./role-capability-policy.ts";
export * from "./role-capability-guard.ts";
export * from "./workspace-layout.ts";
export * from "./agent-control-policy.ts";
export * from "./activity-presenter.ts";
export * from "./defaults.ts";
export * from "./herdr-directory-context.ts";
export * from "./herdr-agent-identity.ts";
export * from "./herdr-agent-identity-integration.ts";
export * from "./herdr-agent-identity-context.ts";
export * from "./herdr-supervisor.ts";
export * from "./herdr-recovery-adapter.ts";
export * from "./herdr-watchdog.ts";
export * from "./mishu-delegation.ts";
export * from "./mishu-routing.ts";
export * from "./message-bus.ts";
export * from "./recovery.ts";
export * from "./plugin.ts";
export * from "./role-memory-context.ts";
export * from "./picode-wechat-adapter.ts";
export * from "./picode-wechat-runtime.ts";
export * from "./wechat-auth-resilience.ts";
export * from "./wechat-residency-entry.ts";
export * from "./wechat-residency-manager.ts";
export * from "./wechat-routing-gateway.ts";

export interface MishuExtensionOptions {
  enabled?: boolean;
  config?: MishuConfigInput;
  dependencies: MishuPluginDependencies;
}

/** Build a Pi extension factory with explicitly supplied integration adapters. */
export function mishuExtension(options: MishuExtensionOptions) {
  return function registerMishu(pi: ExtensionAPI): void {
    const env = process.env;
    const config = resolveMishuConfig({ ...options.config, enabled: options.enabled ?? options.config?.enabled }, env);
    if (config.enabled) {
      const contactAuthority = options.dependencies.identity?.resolve === undefined ? undefined : new AgentContactAuthority({
        verify: (identity) => options.dependencies.identity!.isCurrent(identity),
        resolve: (workspaceId, paneId) => options.dependencies.identity!.resolve!(workspaceId, paneId),
      }, { authorizationVerifier: options.dependencies.identity.authorizationVerifier });
      registerHerdrSupervisor(pi, env, contactAuthority === undefined ? {} : {
        authorizeContact: async ({ target, mode, authorizationRef, instruction, controlAction }) => {
          const sender = options.dependencies.identity?.current();
          if (sender === undefined) throw new Error("Herdr Agent sender identity has not been claimed");
          const profile = DEFAULT_HERDR_ROLE_REGISTRY.resolve(target.workspace_id, target.pane_id);
          if (mode === "authorized-execution" && sender.role === "secretary-improvement") {
            const decision = new AgentControlPolicy().evaluate({ sender, action: controlAction ?? "dispatch", authorizationRef, target: {
              ...sender, role: profile.role, workspaceId: target.workspace_id, paneId: target.pane_id,
              projectScope: profile.projectScope,
            } });
            if (decision.decision === "deny") throw new Error(decision.reason);
          }
          await contactAuthority.create(sender, {
            role: profile.role,
            workspaceId: target.workspace_id,
            paneId: target.pane_id,
            ...(profile.projectScope === undefined ? {} : { projectScope: profile.projectScope }),
            observedCwd: target.foreground_cwd ?? target.cwd,
            ...(target.session_id === undefined ? {} : { observedSessionId: target.session_id }),
          }, mode, authorizationRef, instruction);
        },
      });
    }
    if (config.enabled && options.dependencies.identity !== undefined) {
      const directory = createHerdrDirectoryLoader(pi, { env });
      registerRoleCapabilityGuard(pi, options.dependencies.identity);
      registerAgentContactAdmission(pi, {
        identity: options.dependencies.identity,
        authorizationVerifier: options.dependencies.identity.authorizationVerifier,
      });
      registerMishuRuntimeContext(pi, {
        identity: options.dependencies.identity,
        loadRole: (ctx) => ctx?.cwd === undefined ? undefined : loadRoleProfile(ctx.cwd),
        loadMemory: (ctx) => ctx?.cwd === undefined ? undefined : loadSanitizedMemo(ctx.cwd),
        loadHistory: (ctx) => ctx?.cwd === undefined ? undefined : loadDailyContext(ctx.sessionManager?.getSessionFile?.(), ctx.cwd, Date.now()),
        ...(directory === undefined ? {} : { loadDirectory: directory }),
      });
    }
    createMishuPlugin(
      pi as unknown as MishuPiHost,
      { enabled: config.enabled, resolved: config },
      options.dependencies,
    );
  };
}

/** Build the package's self-contained default P0 extension composition. */
export function defaultMishuExtension(options: DefaultMishuOptions = {}) {
  return function registerDefaultMishu(pi: ExtensionAPI): void {
    const env = options.env ?? process.env;
    const config = resolveMishuConfig(options.config, env);
    const assignmentTracker = options.assignmentTracker ?? new HerdrAssignmentTracker();
    const dependencies = createDefaultMishuDependencies(pi, { ...options, assignmentTracker });
    if (config.enabled) {
      const contactAuthority = dependencies.identity?.resolve === undefined ? undefined : new AgentContactAuthority({
        verify: (identity) => dependencies.identity!.isCurrent(identity),
        resolve: (workspaceId, paneId) => dependencies.identity!.resolve!(workspaceId, paneId),
      }, { authorizationVerifier: dependencies.identity.authorizationVerifier });
      registerHerdrSupervisor(pi, env, {
        ...(contactAuthority === undefined ? {} : {
          authorizeContact: async ({ target, mode, authorizationRef, instruction, controlAction }) => {
            const sender = dependencies.identity?.current();
            if (sender === undefined) throw new Error("Herdr Agent sender identity has not been claimed");
            const profile = DEFAULT_HERDR_ROLE_REGISTRY.resolve(target.workspace_id, target.pane_id);
            if (mode === "authorized-execution" && sender.role === "secretary-improvement") {
              const decision = new AgentControlPolicy().evaluate({ sender, action: controlAction ?? "dispatch", authorizationRef, target: {
                ...sender, role: profile.role, workspaceId: target.workspace_id, paneId: target.pane_id,
                projectScope: profile.projectScope,
              } });
              if (decision.decision === "deny") throw new Error(decision.reason);
            }
            await contactAuthority.create(sender, {
              role: profile.role,
              workspaceId: target.workspace_id,
              paneId: target.pane_id,
              ...(profile.projectScope === undefined ? {} : { projectScope: profile.projectScope }),
              observedCwd: target.foreground_cwd ?? target.cwd,
              ...(target.session_id === undefined ? {} : { observedSessionId: target.session_id }),
            }, mode, authorizationRef, instruction);
          },
        }),
        onInstructed: ({ target, instruction, contactMode }) => {
          if (contactMode !== "authorized-execution") return;
          assignmentTracker.track({
            paneId: target.pane_id,
            workspaceId: target.workspace_id,
            workspaceLabel: target.workspace_label,
            agent: target.agent,
            cwd: target.foreground_cwd ?? target.cwd,
          }, instruction, {
            activeObserved: target.agent_status === "working" || target.agent_status === "blocked",
          });
        },
      });
    }
    if (config.enabled && dependencies.identity !== undefined) {
      const directory = createHerdrDirectoryLoader(pi, { env });
      registerRoleCapabilityGuard(pi, dependencies.identity);
      registerAgentContactAdmission(pi, {
        identity: dependencies.identity,
        authorizationVerifier: dependencies.identity.authorizationVerifier,
      });
      registerMishuRuntimeContext(pi, {
        identity: dependencies.identity,
        loadRole: (ctx) => ctx?.cwd === undefined ? undefined : loadRoleProfile(ctx.cwd),
        loadMemory: (ctx) => ctx?.cwd === undefined ? undefined : loadSanitizedMemo(ctx.cwd),
        loadHistory: (ctx) => ctx?.cwd === undefined ? undefined : loadDailyContext(ctx.sessionManager?.getSessionFile?.(), ctx.cwd, Date.now()),
        ...(directory === undefined ? {} : { loadDirectory: directory }),
      });
    }
    createMishuPlugin(
      pi as unknown as MishuPiHost,
      { enabled: config.enabled, resolved: config },
      dependencies,
    );
  };
}

export default defaultMishuExtension();
