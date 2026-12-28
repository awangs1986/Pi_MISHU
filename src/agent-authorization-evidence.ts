import { createHmac, timingSafeEqual } from "node:crypto";
import type {
  AgentAuthorizationEvidence,
  AgentAuthorizationEvidenceVerifier,
} from "./agent-contact-envelope.ts";

export interface HmacAgentAuthorizationEvidenceOptions {
  secret: string;
  now?: () => Date;
  ttlMs?: number;
}

interface SignedAgentAuthorizationEvidence extends AgentAuthorizationEvidence {
  issuedAt: string;
  expiresAt: string;
  signature: string;
}

function stablePayload(value: Omit<SignedAgentAuthorizationEvidence, "signature">): string {
  return JSON.stringify({
    version: value.version,
    ownerRef: value.ownerRef,
    targetRole: value.targetRole,
    workspaceId: value.workspaceId,
    paneId: value.paneId,
    sessionId: value.sessionId,
    bindingId: value.bindingId,
    bindingEpoch: value.bindingEpoch,
    projectScope: value.projectScope,
    action: value.action,
    issuedAt: value.issuedAt,
    expiresAt: value.expiresAt,
  });
}

function record(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

function exactEvidence(recordValue: Record<string, unknown>): AgentAuthorizationEvidence | undefined {
  if (recordValue.version !== 1) return undefined;
  const strings = ["ownerRef", "targetRole", "workspaceId", "paneId", "sessionId", "bindingId", "projectScope", "action"] as const;
  if (strings.some((key) => typeof recordValue[key] !== "string" || (recordValue[key] as string).trim() === "")) return undefined;
  if (!Number.isSafeInteger(recordValue.bindingEpoch) || Number(recordValue.bindingEpoch) < 1) return undefined;
  return {
    version: 1,
    ownerRef: recordValue.ownerRef as string,
    targetRole: recordValue.targetRole as AgentAuthorizationEvidence["targetRole"],
    workspaceId: recordValue.workspaceId as string,
    paneId: recordValue.paneId as string,
    sessionId: recordValue.sessionId as string,
    bindingId: recordValue.bindingId as string,
    bindingEpoch: Number(recordValue.bindingEpoch),
    projectScope: recordValue.projectScope as string,
    action: recordValue.action as string,
  };
}

function sameEvidence(left: AgentAuthorizationEvidence, right: AgentAuthorizationEvidence): boolean {
  return stablePayload({ ...left, issuedAt: "", expiresAt: "" }) === stablePayload({ ...right, issuedAt: "", expiresAt: "" });
}

/** Authenticated, expiring Authorization Evidence bound to the current target identity epoch. */
export class HmacAgentAuthorizationEvidence implements AgentAuthorizationEvidenceVerifier {
  private readonly secret: Buffer;
  private readonly now: () => Date;
  private readonly ttlMs: number;

  constructor(options: HmacAgentAuthorizationEvidenceOptions) {
    const secret = options.secret.trim();
    if (secret.length < 32) throw new Error("Agent authorization secret must contain at least 32 characters");
    this.secret = Buffer.from(secret, "utf8");
    this.now = options.now ?? (() => new Date());
    this.ttlMs = Math.max(1_000, Math.floor(options.ttlMs ?? 10 * 60_000));
  }

  async mint(input: Omit<AgentAuthorizationEvidence, "version">): Promise<string> {
    const issued = this.now();
    const unsigned: Omit<SignedAgentAuthorizationEvidence, "signature"> = {
      version: 1,
      ...structuredClone(input),
      issuedAt: issued.toISOString(),
      expiresAt: new Date(issued.getTime() + this.ttlMs).toISOString(),
    };
    const signature = createHmac("sha256", this.secret).update(stablePayload(unsigned)).digest("hex");
    return JSON.stringify({ ...unsigned, signature } satisfies SignedAgentAuthorizationEvidence);
  }

  async verify(rawEvidence: string, parsedEvidence: AgentAuthorizationEvidence): Promise<boolean> {
    let decoded: unknown;
    try { decoded = JSON.parse(rawEvidence); } catch { return false; }
    const value = record(decoded);
    if (value === undefined) return false;
    const embedded = exactEvidence(value);
    if (embedded === undefined || !sameEvidence(embedded, parsedEvidence)) return false;
    if (typeof value.issuedAt !== "string" || typeof value.expiresAt !== "string" || typeof value.signature !== "string") return false;
    const issuedAt = Date.parse(value.issuedAt);
    const expiresAt = Date.parse(value.expiresAt);
    const now = this.now().getTime();
    if (!Number.isFinite(issuedAt) || !Number.isFinite(expiresAt) || issuedAt > now + 60_000 || expiresAt <= now || expiresAt - issuedAt > this.ttlMs) return false;
    if (!/^[a-f0-9]{64}$/u.test(value.signature)) return false;
    const unsigned: Omit<SignedAgentAuthorizationEvidence, "signature"> = {
      ...embedded,
      issuedAt: value.issuedAt,
      expiresAt: value.expiresAt,
    };
    const expected = Buffer.from(createHmac("sha256", this.secret).update(stablePayload(unsigned)).digest("hex"), "hex");
    const actual = Buffer.from(value.signature, "hex");
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  }
}
