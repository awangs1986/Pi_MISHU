import { homedir } from "node:os";
import { join } from "node:path";

export type MishuNotificationMode = "silent" | "next-turn" | "immediate";

export interface MishuRoleRoute {
  agent: string;
  model?: string;
  skills?: string[];
}

export interface MishuConfig {
  version: 1;
  enabled: boolean;
  masterWorkspaceId: string;
  notifications: {
    delegationComplete: MishuNotificationMode;
    approvalRequired: MishuNotificationMode;
    cooldownMs: number;
  };
  delegation: {
    rpcTimeoutMs: number;
    circuitBreakerMs: number;
    maxPerCoordination: number;
    maxActive: number;
    roles: Record<"secretary-2" | "secretary-3" | "monitor" | "researcher", MishuRoleRoute>;
  };
  watchdog: {
    enabled: boolean;
    pollMs: number;
    workingThresholdMs: number;
  };
  approval: {
    ttlMs: number;
  };
  continuity: {
    stateDir: string;
    handoffIntervalMs: number;
    snapshotIntervalMs: number;
    handoffRetention: number;
  };
  messages: {
    maxBodyChars: number;
  };
  wechat: {
    enabled: boolean;
    ownerSenderId: string;
    workspaceLabel: string;
    workspaceId: string;
    paneId: string;
    pollAuthorityId: string;
    chatSessionId: string;
  };
}

export interface MishuConfigInput {
  enabled?: boolean;
  masterWorkspaceId?: string;
  notifications?: Partial<MishuConfig["notifications"]>;
  delegation?: Partial<Omit<MishuConfig["delegation"], "roles">> & {
    roles?: Partial<MishuConfig["delegation"]["roles"]>;
  };
  watchdog?: Partial<MishuConfig["watchdog"]>;
  approval?: Partial<MishuConfig["approval"]>;
  continuity?: Partial<MishuConfig["continuity"]>;
  messages?: Partial<MishuConfig["messages"]>;
  wechat?: Partial<MishuConfig["wechat"]>;
}

export const DEFAULT_MISHU_CONFIG: MishuConfig = {
  version: 1,
  enabled: true,
  masterWorkspaceId: "wA",
  notifications: {
    delegationComplete: "silent",
    approvalRequired: "silent",
    cooldownMs: 60_000,
  },
  delegation: {
    rpcTimeoutMs: 10_000,
    circuitBreakerMs: 60_000,
    maxPerCoordination: 3,
    maxActive: 6,
    roles: {
      "secretary-2": { agent: "worker" },
      "secretary-3": { agent: "planner" },
      monitor: { agent: "scout" },
      researcher: { agent: "researcher", skills: ["research"] },
    },
  },
  watchdog: {
    enabled: true,
    pollMs: 5_000,
    workingThresholdMs: 300_000,
  },
  approval: { ttlMs: 600_000 },
  continuity: {
    stateDir: join(homedir(), ".local", "state", "mishu"),
    handoffIntervalMs: 15 * 60_000,
    snapshotIntervalMs: 30_000,
    handoffRetention: 20,
  },
  messages: { maxBodyChars: 4_000 },
  // W4 workspace created with herdr workspace create --no-focus: w11 / w11:p1.
  // Residency remains opt-in and this record is only a future cutover pointer.
  wechat: {
    enabled: false,
    ownerSenderId: "synthetic-owner-id",
    workspaceLabel: "微信秘书",
    workspaceId: "w11",
    paneId: "w11:p1",
    pollAuthorityId: "mishu-wechat-residency",
    chatSessionId: "wechat-secretary-w11",
  },
};

function positive(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : fallback;
}

function positiveInteger(value: unknown, fallback: number): number {
  return Math.max(1, Math.floor(positive(value, fallback)));
}

function envNumber(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

function notificationMode(value: unknown, fallback: MishuNotificationMode): MishuNotificationMode {
  return value === "silent" || value === "next-turn" || value === "immediate" ? value : fallback;
}

export function resolveMishuConfig(input: MishuConfigInput = {}, env: NodeJS.ProcessEnv = process.env): MishuConfig {
  const defaults = DEFAULT_MISHU_CONFIG;
  const roles = { ...defaults.delegation.roles, ...input.delegation?.roles };
  const maxPerCoordination = positiveInteger(input.delegation?.maxPerCoordination ?? envNumber(env["PICODE_MISHU_MAX_DELEGATIONS_PER_TASK"]), defaults.delegation.maxPerCoordination);
  const maxActive = Math.max(maxPerCoordination, positiveInteger(input.delegation?.maxActive ?? envNumber(env["PICODE_MISHU_MAX_ACTIVE_DELEGATIONS"]), defaults.delegation.maxActive));
  return {
    version: 1,
    enabled: input.enabled ?? env["PICODE_MISHU_PLUGIN"] !== "0",
    masterWorkspaceId: input.masterWorkspaceId ?? (env["PICODE_MISHU_WORKSPACE_ID"]?.trim() || defaults.masterWorkspaceId),
    notifications: {
      delegationComplete: notificationMode(input.notifications?.delegationComplete, defaults.notifications.delegationComplete),
      approvalRequired: notificationMode(input.notifications?.approvalRequired, defaults.notifications.approvalRequired),
      cooldownMs: positive(input.notifications?.cooldownMs, defaults.notifications.cooldownMs),
    },
    delegation: {
      rpcTimeoutMs: positive(input.delegation?.rpcTimeoutMs ?? envNumber(env["PICODE_MISHU_RPC_TIMEOUT_MS"]), defaults.delegation.rpcTimeoutMs),
      circuitBreakerMs: positive(input.delegation?.circuitBreakerMs ?? envNumber(env["PICODE_MISHU_CIRCUIT_BREAKER_MS"]), defaults.delegation.circuitBreakerMs),
      maxPerCoordination,
      maxActive,
      roles,
    },
    watchdog: {
      enabled: input.watchdog?.enabled ?? env["PICODE_HERDR_WATCHDOG"] !== "0",
      pollMs: positive(input.watchdog?.pollMs ?? envNumber(env["PICODE_HERDR_WATCHDOG_POLL_MS"]), defaults.watchdog.pollMs),
      workingThresholdMs: positive(input.watchdog?.workingThresholdMs ?? envNumber(env["PICODE_HERDR_WATCHDOG_MS"]), defaults.watchdog.workingThresholdMs),
    },
    approval: {
      ttlMs: positive(input.approval?.ttlMs ?? envNumber(env["PICODE_MISHU_APPROVAL_TTL_MS"]), defaults.approval.ttlMs),
    },
    continuity: {
      stateDir: input.continuity?.stateDir?.trim() || env["PICODE_MISHU_STATE_DIR"]?.trim() || defaults.continuity.stateDir,
      handoffIntervalMs: positive(input.continuity?.handoffIntervalMs ?? envNumber(env["PICODE_MISHU_HANDOFF_MS"]), defaults.continuity.handoffIntervalMs),
      snapshotIntervalMs: positive(input.continuity?.snapshotIntervalMs ?? envNumber(env["PICODE_MISHU_SNAPSHOT_MS"]), defaults.continuity.snapshotIntervalMs),
      handoffRetention: positiveInteger(input.continuity?.handoffRetention ?? envNumber(env["PICODE_MISHU_HANDOFF_RETENTION"]), defaults.continuity.handoffRetention),
    },
    messages: {
      maxBodyChars: Math.min(8_000, positiveInteger(input.messages?.maxBodyChars ?? envNumber(env["PICODE_MISHU_MESSAGE_MAX_CHARS"]), defaults.messages.maxBodyChars)),
    },
    wechat: {
      enabled: input.wechat?.enabled ?? env["PICODE_MISHU_WECHAT"] === "1",
      ownerSenderId: input.wechat?.ownerSenderId?.trim() || env["PICODE_MISHU_WECHAT_OWNER_SENDER"]?.trim() || defaults.wechat.ownerSenderId,
      workspaceLabel: input.wechat?.workspaceLabel?.trim() || env["PICODE_MISHU_WECHAT_WORKSPACE_LABEL"]?.trim() || defaults.wechat.workspaceLabel,
      workspaceId: input.wechat?.workspaceId?.trim() || env["PICODE_MISHU_WECHAT_WORKSPACE_ID"]?.trim() || defaults.wechat.workspaceId,
      paneId: input.wechat?.paneId?.trim() || env["PICODE_MISHU_WECHAT_PANE_ID"]?.trim() || defaults.wechat.paneId,
      pollAuthorityId: input.wechat?.pollAuthorityId?.trim() || defaults.wechat.pollAuthorityId,
      chatSessionId: input.wechat?.chatSessionId?.trim() || defaults.wechat.chatSessionId,
    },
  };
}

export interface MishuDoctorReport {
  healthy: boolean;
  checks: Array<{ name: string; ok: boolean; detail: string }>;
}

export function formatMishuConfig(config: MishuConfig): string {
  return [
    `Mishu ${config.enabled ? "enabled" : "disabled"} · workspace ${config.masterWorkspaceId}`,
    `Notifications delegation=${config.notifications.delegationComplete}, approval=${config.notifications.approvalRequired}`,
    `Watchdog ${config.watchdog.enabled ? "enabled" : "disabled"} · poll ${config.watchdog.pollMs}ms`,
    `Delegation timeout ${config.delegation.rpcTimeoutMs}ms · breaker ${config.delegation.circuitBreakerMs}ms · limits ${config.delegation.maxPerCoordination}/task ${config.delegation.maxActive}/global`,
    `Approval TTL ${config.approval.ttlMs}ms`,
    `Continuity handoff ${config.continuity.handoffIntervalMs}ms · snapshot ${config.continuity.snapshotIntervalMs}ms · ${config.continuity.stateDir}`,
    `Agent Handoff inline limit ${config.messages.maxBodyChars} chars · absolute ceiling 8000`,
    `WeChat ${config.wechat.enabled ? "enabled" : "disabled"} · Owner Sender ${config.wechat.ownerSenderId} · ${config.wechat.workspaceLabel} ${config.wechat.workspaceId}/${config.wechat.paneId}`,
  ].join("\n");
}
