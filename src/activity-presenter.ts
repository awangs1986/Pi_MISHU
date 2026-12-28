export type ActivityState = "accepted" | "working" | "waiting-user" | "completed" | "failed" | "orphaned" | "stopped";
export type BusinessOutcome = "unverified" | "verified-success" | "verified-failure";

export interface ActivityPresentationInput {
  activityId: string;
  kind: "delegation" | "herdr-assignment" | "approval" | "message" | "wechat";
  state: ActivityState;
  summary: string;
  businessOutcome?: BusinessOutcome;
  evidence?: string;
}

export interface ActivityPresentation {
  notificationId: string;
  headline: string;
  text: string;
  terminal: boolean;
  requiresAttention: boolean;
}

const LABELS: Record<ActivityState, string> = {
  accepted: "accepted",
  working: "working",
  "waiting-user": "waiting for user",
  completed: "execution settled",
  failed: "execution failed",
  orphaned: "orphaned",
  stopped: "stopped",
};

export class ActivityPresenter {
  present(input: ActivityPresentationInput): ActivityPresentation {
    const activityId = input.activityId.trim();
    if (activityId === "") throw new Error("Activity ID is required");
    const summary = input.summary.trim();
    if (summary === "") throw new Error("Activity summary is required");
    const outcome = input.businessOutcome ?? "unverified";
    const terminal = input.state === "completed" || input.state === "failed" || input.state === "orphaned" || input.state === "stopped";
    const requiresAttention = input.state === "waiting-user" || input.state === "failed" || input.state === "orphaned";
    const verification = input.state !== "completed"
      ? undefined
      : outcome === "verified-success"
        ? "business outcome: verified success"
        : outcome === "verified-failure"
          ? "business outcome: verified failure"
          : "business outcome: verification required";
    const evidence = input.evidence?.trim();
    return {
      notificationId: `${activityId}:${input.state}`,
      headline: `${input.kind} ${LABELS[input.state]}`,
      text: [summary, `${input.kind}: ${LABELS[input.state]}`, verification, evidence === undefined || evidence === "" ? undefined : `evidence: ${evidence}`]
        .filter((part): part is string => part !== undefined)
        .join("\n"),
      terminal,
      requiresAttention,
    };
  }
}
