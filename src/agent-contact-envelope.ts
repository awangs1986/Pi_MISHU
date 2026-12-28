import { randomUUID } from "node:crypto";
import { realpath } from "node:fs/promises";
import { isAbsolute, relative } from "node:path";
import type { HerdrAgentRole, HerdrAgentRuntimeIdentity } from "./herdr-agent-identity.ts";

export type AgentContactMode = "information-only" | "authorized-execution";

export interface AgentContactTarget {
  role: HerdrAgentRole;
  workspaceId: string;
  paneId: string;
  projectScope?: string;
  observedCwd?: string;
  observedSessionId?: string;
}

export interface AgentAuthorizationEvidence {
  version: 1;
  ownerRef: string;
  targetRole: HerdrAgentRole;
  workspaceId: string;
  paneId: string;
  sessionId: string;
  bindingId: string;
  bindingEpoch: number;
  projectScope: string;
  action: string;
}

export interface AgentContactEnvelope {
  version: 1;
  messageId: string;
  sender: HerdrAgentRuntimeIdentity;
  target: HerdrAgentRuntimeIdentity;
  mode: AgentContactMode;
  authorizationRef?: string;
  requestedAction?: string;
  createdAt: string;
}

export interface AgentContactIdentityDirectory {
  verify(identity: HerdrAgentRuntimeIdentity): Promise<boolean>;
  resolve(workspaceId: string, paneId: string): Promise<HerdrAgentRuntimeIdentity | undefined>;
}

export interface AgentAuthorizationEvidenceVerifier {
  verify(rawEvidence: string, parsedEvidence: AgentAuthorizationEvidence): Promise<boolean>;
  mint?(input: Omit<AgentAuthorizationEvidence, "version">): Promise<string>;
}

export interface AgentContactAuthorityOptions {
  newMessageId?: () => string;
  now?: () => Date;
  dispatchReleased?: boolean;
  canonicalize?: (path: string) => Promise<string>;
  authorizationVerifier?: AgentAuthorizationEvidenceVerifier;
}

const DEVELOPMENT_ROLES = new Set<HerdrAgentRole>([
  "secretary-improvement",
  "company-maintainer",
  "advanced-technical-expert",
  "network-administrator",
  "picode-development",
  "picode-development-2",
  "picode-improvement",
  "gt7website",
  "v3android",
  "documentation",
  "pulse-gs",
]);

export function isDevelopmentAgentRole(role: HerdrAgentRole): boolean {
  return DEVELOPMENT_ROLES.has(role);
}

function sameBinding(left: HerdrAgentRuntimeIdentity, right: HerdrAgentRuntimeIdentity): boolean {
  return left.role === right.role
    && left.workspaceId === right.workspaceId
    && left.paneId === right.paneId
    && left.sessionId === right.sessionId
    && left.bindingId === right.bindingId
    && left.epoch === right.epoch
    && left.projectScope === right.projectScope;
}

function pathWithin(scope: string, candidate: string): boolean {
  const path = relative(scope, candidate);
  return path === "" || (!path.startsWith("..") && !isAbsolute(path));
}

function nonEmpty(value: unknown, label: string): string {
  if (typeof value !== "string" || value.trim() === "") throw new Error(`Authorization Evidence requires ${label}`);
  return value.trim();
}

export function parseAgentAuthorizationEvidence(value: string): AgentAuthorizationEvidence {
  let parsed: unknown;
  try { parsed = JSON.parse(value); }
  catch { throw new Error("Authorization Evidence must be a scoped JSON record"); }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Authorization Evidence must be a scoped JSON record");
  }
  const record = parsed as Record<string, unknown>;
  if (record.version !== 1) throw new Error("Authorization Evidence version must be 1");
  return {
    version: 1,
    ownerRef: nonEmpty(record.ownerRef, "ownerRef"),
    targetRole: nonEmpty(record.targetRole, "targetRole") as HerdrAgentRole,
    workspaceId: nonEmpty(record.workspaceId, "workspaceId"),
    paneId: nonEmpty(record.paneId, "paneId"),
    sessionId: nonEmpty(record.sessionId, "sessionId"),
    bindingId: nonEmpty(record.bindingId, "bindingId"),
    bindingEpoch: Number(record.bindingEpoch),
    projectScope: nonEmpty(record.projectScope, "Project Scope"),
    action: nonEmpty(record.action, "action"),
  };
}

export async function verifyAgentAuthorizationEvidence(
  value: string,
  target: HerdrAgentRuntimeIdentity,
  requestedAction: string | undefined,
  canonicalize: (path: string) => Promise<string>,
  verifier: AgentAuthorizationEvidenceVerifier | undefined,
): Promise<void> {
  const evidence = parseAgentAuthorizationEvidence(value);
  if (evidence.targetRole !== target.role) throw new Error("Authorization Evidence Target Role mismatch");
  if (!Number.isSafeInteger(evidence.bindingEpoch) || evidence.bindingEpoch < 1) throw new Error("Authorization Evidence requires a positive Binding Epoch");
  if (evidence.workspaceId !== target.workspaceId || evidence.paneId !== target.paneId) {
    throw new Error("Authorization Evidence Herdr Location mismatch");
  }
  if (evidence.sessionId !== target.sessionId || evidence.bindingId !== target.bindingId || evidence.bindingEpoch !== target.epoch) {
    throw new Error("Authorization Evidence Pi Session/Binding Epoch mismatch");
  }
  if (target.projectScope === undefined) throw new Error("Authorized execution target has no registered Project Scope");
  const evidenceScope = await canonicalize(evidence.projectScope);
  if (evidenceScope !== target.projectScope) throw new Error("Authorization Evidence Project Scope mismatch");
  const action = requestedAction?.trim();
  if (action === undefined || action === "" || evidence.action !== action) throw new Error("Authorization Evidence action mismatch");
  if (verifier === undefined) throw new Error("Authentic Authorization Evidence verifier is unavailable");
  if (!await verifier.verify(value, evidence)) throw new Error("Authorization Evidence authenticity check failed");
}

export class AgentContactAuthority {
  private readonly directory: AgentContactIdentityDirectory;
  private readonly newMessageId: () => string;
  private readonly now: () => Date;
  private readonly dispatchReleased: boolean;
  private readonly canonicalize: (path: string) => Promise<string>;
  private readonly authorizationVerifier: AgentAuthorizationEvidenceVerifier | undefined;

  constructor(directory: AgentContactIdentityDirectory, options: AgentContactAuthorityOptions = {}) {
    this.directory = directory;
    this.newMessageId = options.newMessageId ?? randomUUID;
    this.now = options.now ?? (() => new Date());
    this.dispatchReleased = options.dispatchReleased === true;
    this.canonicalize = options.canonicalize ?? realpath;
    this.authorizationVerifier = options.authorizationVerifier;
  }

  async mintAuthorizationEvidence(
    target: AgentContactTarget,
    ownerRef: string,
    requestedAction: string,
  ): Promise<string> {
    if (this.authorizationVerifier?.mint === undefined) throw new Error("Authentic Authorization Evidence minting is unavailable");
    const currentTarget = await this.directory.resolve(target.workspaceId, target.paneId);
    if (currentTarget === undefined) throw new Error(`Agent contact target has no live identity: ${target.workspaceId}/${target.paneId}`);
    if (target.role !== currentTarget.role || target.workspaceId !== currentTarget.workspaceId || target.paneId !== currentTarget.paneId) {
      throw new Error("Authorization Evidence target Role/Herdr Location mismatch");
    }
    if (target.observedSessionId?.trim() !== currentTarget.sessionId) throw new Error("Authorization Evidence requires the fresh target Pi Session");
    if (currentTarget.projectScope === undefined || target.projectScope === undefined || target.observedCwd === undefined) {
      throw new Error("Authorization Evidence requires an exact Project Scope and observed cwd");
    }
    const [registeredScope, claimedScope, observedCwd] = await Promise.all([
      this.canonicalize(currentTarget.projectScope),
      this.canonicalize(target.projectScope),
      this.canonicalize(target.observedCwd),
    ]);
    if (registeredScope !== claimedScope || !pathWithin(registeredScope, observedCwd)) throw new Error("Authorization Evidence Project Scope mismatch");
    if (isDevelopmentAgentRole(currentTarget.role) && !this.dispatchReleased) {
      throw new Error("Dispatch Quarantine blocks authorized execution until independent QA PASS and explicit owner release");
    }
    const action = nonEmpty(requestedAction, "action");
    const rawEvidence = await this.authorizationVerifier.mint({
      ownerRef: nonEmpty(ownerRef, "ownerRef"),
      targetRole: currentTarget.role,
      workspaceId: currentTarget.workspaceId,
      paneId: currentTarget.paneId,
      sessionId: currentTarget.sessionId,
      bindingId: currentTarget.bindingId,
      bindingEpoch: currentTarget.epoch,
      projectScope: registeredScope,
      action,
    });
    await verifyAgentAuthorizationEvidence(rawEvidence, { ...currentTarget, projectScope: registeredScope }, action, this.canonicalize, this.authorizationVerifier);
    return rawEvidence;
  }

  async create(
    sender: HerdrAgentRuntimeIdentity,
    target: AgentContactTarget,
    mode: AgentContactMode,
    authorizationRef?: string,
    requestedAction?: string,
  ): Promise<AgentContactEnvelope> {
    if (!await this.directory.verify(sender)) throw new Error("Agent contact sender identity is stale");
    const currentTarget = await this.directory.resolve(target.workspaceId, target.paneId);
    if (currentTarget === undefined) throw new Error(`Agent contact target has no live identity: ${target.workspaceId}/${target.paneId}`);
    if (target.role !== currentTarget.role) throw new Error(`Target Role mismatch: expected ${target.role}, current ${currentTarget.role}`);
    if (target.workspaceId !== currentTarget.workspaceId || target.paneId !== currentTarget.paneId) {
      throw new Error("Target Herdr Location mismatch");
    }
    const observedSessionId = target.observedSessionId?.trim();
    if (observedSessionId !== undefined && observedSessionId !== "" && observedSessionId !== currentTarget.sessionId) {
      throw new Error("Target Pi Session mismatch between fresh Herdr Directory and identity binding");
    }
    if (mode === "authorized-execution" && (observedSessionId === undefined || observedSessionId === "")) {
      throw new Error("Authorized execution requires a fresh target Pi Session attestation");
    }

    const expectedScope = target.projectScope?.trim();
    const observedCwd = target.observedCwd?.trim();
    let attestedTarget = structuredClone(currentTarget);
    if (expectedScope !== undefined && expectedScope !== "") {
      if (currentTarget.projectScope === undefined) throw new Error("Target identity has no registered Project Scope");
      const [claimedScope, observedScope, observedPath] = await Promise.all([
        this.canonicalize(expectedScope),
        this.canonicalize(currentTarget.projectScope),
        this.canonicalize(observedCwd === undefined || observedCwd === "" ? expectedScope : observedCwd),
      ]);
      if (claimedScope !== observedScope || !pathWithin(observedScope, observedPath)) throw new Error("Target Project Scope mismatch");
      attestedTarget = { ...attestedTarget, projectScope: observedScope };
    } else if (mode === "authorized-execution" && isDevelopmentAgentRole(currentTarget.role)) {
      throw new Error("Authorized execution requires an exact canonical Project Scope");
    }

    const evidence = authorizationRef?.trim();
    if (mode === "authorized-execution") {
      if (evidence === undefined || evidence === "") throw new Error("Authorized Agent contact requires Authorization Evidence");
      if (isDevelopmentAgentRole(currentTarget.role) && !this.dispatchReleased) {
        throw new Error("Dispatch Quarantine blocks authorized execution until independent QA PASS and explicit owner release");
      }
      await verifyAgentAuthorizationEvidence(evidence, attestedTarget, requestedAction, this.canonicalize, this.authorizationVerifier);
    }
    return {
      version: 1,
      messageId: this.newMessageId(),
      sender: structuredClone(sender),
      target: attestedTarget,
      mode,
      ...(evidence === undefined || evidence === "" ? {} : { authorizationRef: evidence }),
      ...(requestedAction?.trim() === undefined || requestedAction.trim() === "" ? {} : { requestedAction: requestedAction.trim() }),
      createdAt: this.now().toISOString(),
    };
  }

  async verify(
    envelope: AgentContactEnvelope,
    receiver?: HerdrAgentRuntimeIdentity,
    receiverCwd?: string,
  ): Promise<boolean> {
    if (envelope.version !== 1) return false;
    if (envelope.mode === "authorized-execution" && (envelope.authorizationRef === undefined || envelope.authorizationRef.trim() === "")) return false;
    if (!await this.directory.verify(envelope.sender)) return false;
    const target = await this.directory.resolve(envelope.target.workspaceId, envelope.target.paneId);
    if (target === undefined || !sameBinding(target, envelope.target)) return false;
    if (receiver !== undefined && !sameBinding(receiver, envelope.target)) return false;
    if (envelope.target.projectScope !== undefined && receiverCwd !== undefined) {
      try {
        const [scope, cwd] = await Promise.all([this.canonicalize(envelope.target.projectScope), this.canonicalize(receiverCwd)]);
        if (scope !== envelope.target.projectScope || !pathWithin(scope, cwd)) return false;
      } catch { return false; }
    }
    if (envelope.mode === "authorized-execution") {
      try {
        await verifyAgentAuthorizationEvidence(envelope.authorizationRef!, envelope.target, envelope.requestedAction, this.canonicalize, this.authorizationVerifier);
      } catch { return false; }
    }
    return true;
  }
}
