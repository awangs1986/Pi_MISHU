export const DEFAULT_MISHU_WORKSPACE_ID = "wA";

/**
 * Single authority for cross-workspace notifications.
 *
 * Herdr gives every Pi process the current workspace identity. Only the
 * configured Mishu workspace may own approval relays or cross-agent monitors;
 * every other process must keep those listeners entirely unregistered.
 */
export function isMishuMasterWorkspace(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env["HERDR_ENV"] !== "1") return false;
  const current = env["HERDR_WORKSPACE_ID"]?.trim();
  const master = env["PICODE_MISHU_WORKSPACE_ID"]?.trim() || DEFAULT_MISHU_WORKSPACE_ID;
  return current !== undefined && current !== "" && current === master;
}
