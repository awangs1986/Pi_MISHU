import type { HerdrAgentRuntimeIdentity } from "./herdr-agent-identity.ts";

export type AgentControlAction = "read-only-p0s-qa" | "dispatch" | "retry" | "steer" | "stop" | "deploy";
export interface AgentControlRequest { sender: HerdrAgentRuntimeIdentity; target: HerdrAgentRuntimeIdentity; action: AgentControlAction; authorizationRef?: string; }
export interface AgentControlDecision { decision: "allow" | "deny"; reason: string; }

/** Target-level cross-agent control policy, intentionally separate from local tool capabilities. */
export class AgentControlPolicy {
  evaluate(request: AgentControlRequest): AgentControlDecision {
    const { sender, target, action } = request;
    if (sender.role === "secretary-improvement" && action === "read-only-p0s-qa") {
      if (target.role !== "company-tester" || target.workspaceId !== "wJ" || target.paneId !== "wJ:p1") return { decision: "deny", reason: "P0-S QA requires exact company-tester wJ:p1 target" };
      if (target.projectScope !== "/home/example/mishu-qa") return { decision: "deny", reason: "QA target must use /home/example/mishu-qa Project Scope" };
      if (request.authorizationRef?.trim() === undefined || request.authorizationRef.trim() === "") return { decision: "deny", reason: "read-only-p0s-qa requires Owner Authorization Evidence" };
      return { decision: "allow", reason: "bounded read-only P0-S QA control allowed" };
    }
    return { decision: "deny", reason: "sender is not authorized for this cross-agent control action" };
  }
}
