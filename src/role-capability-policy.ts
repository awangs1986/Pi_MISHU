import type { HerdrAgentRole, HerdrAgentRuntimeIdentity } from "./herdr-agent-identity.ts";

export type ActionRiskClass = "observe" | "local-change" | "external-effect" | "destructive";
export type AgentCapability = "observe" | "consult" | "local-change" | "test" | "operations" | "deploy" | "agent-control" | "agent-contact" | "authorize";
export type CapabilityDecision = "allow" | "approval-required" | "deny";

export interface CapabilityRequest {
  identity: HerdrAgentRuntimeIdentity;
  toolName: string;
  arguments: unknown;
  authorizationRef?: string;
}

export interface CapabilityEvaluation {
  decision: CapabilityDecision;
  capability: AgentCapability;
  riskClass: ActionRiskClass;
  reason: string;
}

const ROLE_CAPABILITIES: Record<HerdrAgentRole, ReadonlySet<AgentCapability>> = {
  "primary-secretary": new Set(["observe", "consult", "agent-control", "agent-contact", "authorize"]),
  "secretary-improvement": new Set(["observe", "consult", "local-change", "test", "agent-contact"]),
  "wechat-secretary": new Set(["observe", "consult", "agent-control", "agent-contact"]),
  "company-advisor": new Set(["observe", "consult", "agent-contact"]),
  "company-tester": new Set(["observe", "test", "agent-contact"]),
  "company-tester-2": new Set(["observe", "test", "agent-contact"]),
  "company-maintainer": new Set(["observe", "local-change", "test", "operations", "agent-contact"]),
  "advanced-technical-expert": new Set(["observe", "consult", "local-change", "test", "agent-contact"]),
  "network-administrator": new Set(["observe", "local-change", "operations", "deploy", "agent-contact"]),
  "picode-development": new Set(["observe", "local-change", "test", "agent-contact"]),
  "picode-development-2": new Set(["observe", "local-change", "test", "agent-contact"]),
  "picode-improvement": new Set(["observe", "local-change", "test", "agent-contact"]),
  gt7website: new Set(["observe", "local-change", "test", "deploy", "agent-contact"]),
  v3android: new Set(["observe", "local-change", "test", "agent-contact"]),
  documentation: new Set(["observe", "local-change", "agent-contact"]),
  "pulse-gs": new Set(["observe", "local-change", "test", "agent-contact"]),
  "temporary-secretary": new Set(["observe", "consult", "agent-contact"]),
};

function record(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function readOnlyShell(command: string): boolean {
  const segments = command.split(/&&|\|\||;/u).map((part) => part.trim()).filter(Boolean);
  return segments.length > 0 && segments.every((segment) => /^(?:pwd|ls(?:\s|$)|find(?:\s|$)|rg(?:\s|$)|grep(?:\s|$)|cat(?:\s|$)|head(?:\s|$)|tail(?:\s|$)|wc(?:\s|$)|git\s+(?:status|diff|log|show|rev-parse|branch\s+--show-current)(?:\s|$))/u.test(segment));
}

function bashEvaluation(command: string): Pick<CapabilityEvaluation, "capability" | "riskClass"> {
  if (/(?:^|\s)(?:rm\s+-rf|mkfs(?:\.|\s)|shutdown|reboot|poweroff|DROP\s+(?:DATABASE|TABLE)|git\s+reset\s+--hard)(?:\s|$)/iu.test(command)) {
    return { capability: "operations", riskClass: "destructive" };
  }
  if (/(?:git\s+push|npm\s+publish|\bdeploy\b|\bssh\b|\bscp\b|\brsync\b|systemctl|sudo\s+apt|curl\b[^\n]*(?:-X\s*(?:POST|PUT|PATCH|DELETE)|--data))/iu.test(command)) {
    return { capability: /(?:git\s+push|npm\s+publish|\bdeploy\b|\bscp\b|\brsync\b)/iu.test(command) ? "deploy" : "operations", riskClass: "external-effect" };
  }
  if (/(?:npm\s+(?:test|run\s+(?:test|check|typecheck|lint))|node\b[^\n]*--test|pytest|cargo\s+test|gradle\w*\s+test)/iu.test(command)) {
    return { capability: "test", riskClass: "local-change" };
  }
  if (readOnlyShell(command)) return { capability: "observe", riskClass: "observe" };
  return { capability: "local-change", riskClass: "local-change" };
}

export function classifyToolAction(toolName: string, args: unknown): Pick<CapabilityEvaluation, "capability" | "riskClass"> {
  const input = record(args);
  if (["read", "web_search", "serper_search", "source_check", "fetch_content", "get_search_content", "search_tools"].includes(toolName)) return { capability: "observe", riskClass: "observe" };
  if (toolName === "edit" || toolName === "write" || toolName === "image_gen") return { capability: "local-change", riskClass: "local-change" };
  if (toolName === "bash") return bashEvaluation(String(input.command ?? ""));
  if (toolName === "herdr_supervisor") return input.action === "instruct"
    ? {
      // Target-level authorization (including the bounded P0-S QA action) is
      // evaluated by AgentControlPolicy. Keep that decision reachable from
      // the local guard without granting wB arbitrary control actions.
      capability: input.contactMode === "information-only" || input.controlAction === "read-only-p0s-qa"
        ? "agent-contact"
        : "agent-control",
      riskClass: "external-effect",
    }
    : { capability: "observe", riskClass: "observe" };
  if (toolName === "mishu_delegate") return ["dispatch", "retry", "steer", "stop"].includes(String(input.action)) ? { capability: "agent-control", riskClass: "external-effect" } : { capability: "observe", riskClass: "observe" };
  if (toolName === "mishu_message") return input.action === "send"
    ? { capability: input.type === "authorized-execution" ? "agent-control" : "agent-contact", riskClass: "external-effect" }
    : ["ack", "artifact-store"].includes(String(input.action))
      ? { capability: "agent-contact", riskClass: "external-effect" }
      : { capability: "observe", riskClass: "observe" };
  if (toolName === "mishu_approval") return input.action === "respond" ? { capability: "authorize", riskClass: "external-effect" } : { capability: "observe", riskClass: "observe" };
  return { capability: "operations", riskClass: "external-effect" };
}

export class RoleCapabilityPolicy {
  evaluate(request: CapabilityRequest): CapabilityEvaluation {
    const classified = classifyToolAction(request.toolName, request.arguments);
    const allowed = ROLE_CAPABILITIES[request.identity.role].has(classified.capability);
    if (!allowed) {
      return {
        ...classified,
        decision: "deny",
        reason: `${request.identity.role} is not allowed to perform capability ${classified.capability} (${classified.riskClass})`,
      };
    }
    const informationOnlyContact = classified.capability === "agent-contact";
    if ((classified.riskClass === "destructive" || (classified.riskClass === "external-effect" && !informationOnlyContact)) && request.authorizationRef?.trim() === undefined) {
      return {
        ...classified,
        decision: "approval-required",
        reason: `${classified.riskClass} requires explicit Authorization Evidence`,
      };
    }
    return { ...classified, decision: "allow", reason: "allowed by local Herdr Agent role policy" };
  }
}
