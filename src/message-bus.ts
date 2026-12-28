import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, readdir, realpath, rename, rm, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { isAbsolute, join, relative, resolve } from "node:path";
import { StringEnum } from "./enum-schema.ts";
import { Type } from "typebox";
import { redactContinuityText } from "./continuity.ts";
import { isDevelopmentAgentRole, type AgentContactMode } from "./agent-contact-envelope.ts";
import { DEFAULT_HERDR_ROLE_REGISTRY, type HerdrAgentRole } from "./herdr-agent-identity.ts";

export const DEFAULT_AGENT_HANDOFF_MAX_CHARS = 4_000;
export const ABSOLUTE_AGENT_HANDOFF_MAX_CHARS = 8_000;

export type AgentMessageType = "information-only" | "authorized-execution" | "status-update" | "result" | "approval-request";
export type AgentMessageDelivery = "pending" | "acknowledged";

export interface HandoffArtifactReference {
  version: 1;
  artifactId: string;
  path: string;
  sha256: string;
  bytes: number;
  projectScope: string;
  sourceCreatedAt: string;
  createdAt: string;
  expiresAt: string;
  suggestedRange?: { offset: number; length: number };
}

export interface AgentHandoff {
  summary: string;
  confirmedFacts: string[];
  status: string;
  requestedAction: string;
  contactMode: AgentContactMode;
  authorizationRef?: string;
  evidence?: string[];
  artifacts?: HandoffArtifactReference[];
}

export interface AgentMessageInput {
  messageId?: string;
  sender: string;
  recipient: string;
  type?: AgentMessageType;
  subject?: string;
  /** Legacy compatibility only. New messages must use handoff. */
  body?: string;
  handoff?: AgentHandoff;
  authorizationRef?: string;
  replyTo?: string;
}

export interface AgentMessage {
  version: 1;
  messageId: string;
  sender: string;
  recipient: string;
  type: AgentMessageType;
  subject?: string;
  body: string;
  handoff: AgentHandoff;
  authorizationRef?: string;
  replyTo?: string;
  createdAt: string;
  delivery: AgentMessageDelivery;
  acknowledgedAt?: string;
}

export interface MessageQuery {
  sender?: string;
  recipient?: string;
  type?: AgentMessageType;
  includeAcknowledged?: boolean;
}

export interface AgentMessageBus {
  send(message: AgentMessageInput): Promise<AgentMessage>;
  inbox(recipient: string, options?: { includeAcknowledged?: boolean }): Promise<AgentMessage[]>;
  acknowledge(messageId: string, recipient: string): Promise<AgentMessage>;
  history(query?: MessageQuery): Promise<AgentMessage[]>;
}

const HANDOFF_ARTIFACT_SCHEMA = Type.Object({
  version: Type.Literal(1),
  artifactId: Type.String(),
  path: Type.String(),
  sha256: Type.String(),
  bytes: Type.Integer(),
  projectScope: Type.String(),
  sourceCreatedAt: Type.String(),
  createdAt: Type.String(),
  expiresAt: Type.String(),
  suggestedRange: Type.Optional(Type.Object({ offset: Type.Integer(), length: Type.Integer() })),
});

const AGENT_HANDOFF_SCHEMA = Type.Object({
  summary: Type.String({ description: "Concise normalized summary; never a screen or transcript dump" }),
  confirmedFacts: Type.Array(Type.String()),
  status: Type.String(),
  requestedAction: Type.String(),
  contactMode: StringEnum(["information-only", "authorized-execution"] as const),
  authorizationRef: Type.Optional(Type.String()),
  evidence: Type.Optional(Type.Array(Type.String())),
  artifacts: Type.Optional(Type.Array(HANDOFF_ARTIFACT_SCHEMA)),
});

export const MISHU_MESSAGE_PARAMETERS = Type.Object({
  action: StringEnum(["send", "inbox", "inspect", "ack", "history", "artifact-store", "artifact-read"] as const),
  recipient: Type.Optional(Type.String({ description: "Recipient Herdr pane ID, for example wA:p1" })),
  type: Type.Optional(StringEnum(["information-only", "authorized-execution", "status-update", "result", "approval-request"] as const)),
  subject: Type.Optional(Type.String()),
  handoff: Type.Optional(AGENT_HANDOFF_SCHEMA),
  authorizationRef: Type.Optional(Type.String({ description: "Explicit owner authorization reference required for authorized-execution" })),
  replyTo: Type.Optional(Type.String()),
  messageId: Type.Optional(Type.String()),
  includeAcknowledged: Type.Optional(Type.Boolean()),
  projectScope: Type.Optional(Type.String({ description: "Canonical project root bound to a new Handoff Artifact" })),
  content: Type.Optional(Type.String({ description: "Raw evidence to redact and store in neutral artifact storage; never forwarded inline" })),
  sourceCreatedAt: Type.Optional(Type.String()),
  suggestedOffset: Type.Optional(Type.Integer({ minimum: 0 })),
  suggestedLength: Type.Optional(Type.Integer({ minimum: 1, maximum: ABSOLUTE_AGENT_HANDOFF_MAX_CHARS })),
  artifact: Type.Optional(HANDOFF_ARTIFACT_SCHEMA),
  offset: Type.Optional(Type.Integer({ minimum: 0 })),
  length: Type.Optional(Type.Integer({ minimum: 1, maximum: ABSOLUTE_AGENT_HANDOFF_MAX_CHARS })),
});

export interface FileAgentMessageBusOptions {
  stateDir?: string;
  now?: () => Date;
  id?: () => string;
  maxBodyChars?: number;
  absoluteMaxBodyChars?: number;
  /** Authenticates and scopes every authorized-execution delivery before persistence. */
  authorizeExecution?(input: {
    sender: string;
    recipient: string;
    authorizationRef: string;
    requestedAction: string;
  }): Promise<void> | void;
  /** Programmatic release seam only; production defaults to Dispatch Quarantine. */
  dispatchReleased?: boolean;
}

function required(value: string | undefined, label: string, max: number): string {
  const trimmed = value?.trim() ?? "";
  if (trimmed === "") throw new Error(`${label} must not be empty`);
  if (Array.from(trimmed).length > max) throw new Error(`${label} exceeds ${max} characters`);
  return trimmed;
}

function optional(value: string | undefined, label: string, max: number): string | undefined {
  if (value === undefined) return undefined;
  return required(value, label, max);
}

function messageFile(messagesDir: string, messageId: string): string {
  const key = createHash("sha256").update(messageId).digest("hex");
  return join(messagesDir, `${key}.json`);
}

async function atomicMessage(path: string, message: AgentMessage): Promise<void> {
  const temporary = `${path}.${process.pid}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, `${JSON.stringify(message, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
    await rename(temporary, path);
  } catch (error) {
    await rm(temporary, { force: true }).catch(() => undefined);
    throw error;
  }
}

function normalizeText(value: string, label: string, max: number): string {
  return redactContinuityText(required(value, label, max));
}

function normalizeStringList(value: string[] | undefined, label: string, maxItems: number, maxItemChars: number): string[] {
  if (!Array.isArray(value) || value.length === 0) throw new Error(`Agent Handoff requires ${label}`);
  if (value.length > maxItems) throw new Error(`Agent Handoff ${label} exceeds ${maxItems} items`);
  return value.map((item, index) => normalizeText(item, `${label}[${index}]`, maxItemChars));
}

const RAW_DUMP_PATTERNS = [
  /(?:recent output|terminal output|full transcript|conversation transcript|screen dump)\s*:/iu,
  /(?:^|\n)(?:[^\n]{0,180}\n){64,}/u,
  /(?:^|\n)[┌┐└┘─│]{4,}/u,
  /(?:screenshot|截图).*(?:text|文本|dump|转储)/iu,
  /(?:raw|full|complete|unfiltered)\s+(?:log|terminal|conversation|transcript)/iu,
];

export function assertSafeAgentHandoffText(value: string): void {
  const normalized = value.replace(/\r\n?/gu, "\n");
  if (normalized.split("\n").length > 64 || RAW_DUMP_PATTERNS.some((pattern) => pattern.test(normalized))) {
    throw new Error("Agent Handoff rejects full-screen, terminal, conversation, screenshot-text, or unfiltered raw log payloads");
  }
}

function artifactReference(value: HandoffArtifactReference): HandoffArtifactReference {
  const sha256 = required(value.sha256, "artifact sha256", 64);
  if (!/^[a-f0-9]{64}$/u.test(sha256)) throw new Error("artifact sha256 must be a lowercase SHA-256 digest");
  if (!Number.isSafeInteger(value.bytes) || value.bytes < 0) throw new Error("artifact bytes must be a non-negative integer");
  const reference: HandoffArtifactReference = {
    version: 1,
    artifactId: required(value.artifactId, "artifactId", 200),
    path: required(value.path, "artifact path", 4_096),
    sha256,
    bytes: value.bytes,
    projectScope: required(value.projectScope, "artifact Project Scope", 4_096),
    sourceCreatedAt: required(value.sourceCreatedAt, "artifact sourceCreatedAt", 100),
    createdAt: required(value.createdAt, "artifact createdAt", 100),
    expiresAt: required(value.expiresAt, "artifact expiresAt", 100),
    ...(value.suggestedRange === undefined ? {} : { suggestedRange: boundedRange(value.suggestedRange) }),
  };
  return reference;
}

function boundedRange(value: { offset: number; length: number }): { offset: number; length: number } {
  if (!Number.isSafeInteger(value.offset) || value.offset < 0) throw new Error("Artifact range offset must be a non-negative integer");
  if (!Number.isSafeInteger(value.length) || value.length <= 0 || value.length > ABSOLUTE_AGENT_HANDOFF_MAX_CHARS) {
    throw new Error(`Artifact reads are bounded to ${ABSOLUTE_AGENT_HANDOFF_MAX_CHARS} bytes`);
  }
  return { offset: value.offset, length: value.length };
}

function timestamp(value: string, label: string): number {
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) throw new Error(`Handoff Artifact ${label} must be a valid timestamp`);
  return parsed;
}

function normalizeHandoff(input: AgentHandoff, maxChars: number): AgentHandoff {
  if (input === null || typeof input !== "object" || Array.isArray(input)) throw new Error("message send requires a structured Agent Handoff");
  const contactMode = input.contactMode;
  if (contactMode !== "information-only" && contactMode !== "authorized-execution") throw new Error("Agent Handoff requires contactMode");
  const authorizationRef = optional(input.authorizationRef, "Authorization Evidence", 1_000);
  if (contactMode === "authorized-execution" && authorizationRef === undefined) {
    throw new Error("authorized-execution Agent Handoff requires Authorization Evidence");
  }
  const normalized: AgentHandoff = {
    summary: normalizeText(input.summary, "handoff summary", maxChars),
    confirmedFacts: normalizeStringList(input.confirmedFacts, "confirmedFacts", 24, 1_000),
    status: normalizeText(input.status, "handoff status", 500),
    requestedAction: normalizeText(input.requestedAction, "requestedAction", 2_000),
    contactMode,
    ...(authorizationRef === undefined ? {} : { authorizationRef: redactContinuityText(authorizationRef) }),
    ...(input.evidence === undefined || input.evidence.length === 0 ? {} : { evidence: normalizeStringList(input.evidence, "evidence", 16, 1_000) }),
    ...(input.artifacts === undefined || input.artifacts.length === 0 ? {} : { artifacts: input.artifacts.map(artifactReference) }),
  };
  const inlineText = [
    normalized.summary,
    ...normalized.confirmedFacts,
    normalized.status,
    normalized.requestedAction,
    ...(normalized.evidence ?? []),
  ].join("\n");
  assertSafeAgentHandoffText(inlineText);
  const serialized = JSON.stringify(normalized);
  if (Array.from(serialized).length > maxChars) {
    throw new Error(`Agent Handoff exceeds ${maxChars} characters; store raw evidence as a Handoff Artifact`);
  }
  return normalized;
}

function bodyFromHandoff(handoff: AgentHandoff): string {
  const facts = handoff.confirmedFacts.map((fact) => `- ${fact}`).join("\n");
  const evidence = handoff.evidence?.map((item) => `- ${item}`).join("\n");
  const artifacts = handoff.artifacts?.map((item) => `- ${item.artifactId} sha256=${item.sha256} range=${item.suggestedRange?.offset ?? 0}:${item.suggestedRange?.length ?? 0}`).join("\n");
  return [
    `Summary: ${handoff.summary}`,
    `Confirmed facts:\n${facts}`,
    `Status: ${handoff.status}`,
    `Requested action: ${handoff.requestedAction}`,
    `Contact mode: ${handoff.contactMode}`,
    handoff.authorizationRef === undefined ? undefined : `Authorization Evidence: ${handoff.authorizationRef}`,
    evidence === undefined ? undefined : `Evidence:\n${evidence}`,
    artifacts === undefined ? undefined : `Artifacts:\n${artifacts}`,
  ].filter((value): value is string => value !== undefined).join("\n");
}

function recipientRole(recipientValue: string): HerdrAgentRole | undefined {
  const recipient = recipientValue.trim();
  const pane = /^([^:]+):p[1-9]\d*$/u.exec(recipient);
  if (pane === null) return undefined;
  try {
    return DEFAULT_HERDR_ROLE_REGISTRY.resolve(pane[1]!, recipient).role;
  } catch {
    return undefined;
  }
}

function equalMessage(left: AgentMessage, right: AgentMessage): boolean {
  const stable = (message: AgentMessage) => ({
    messageId: message.messageId,
    sender: message.sender,
    recipient: message.recipient,
    type: message.type,
    subject: message.subject,
    body: message.body,
    handoff: message.handoff,
    authorizationRef: message.authorizationRef,
    replyTo: message.replyTo,
  });
  return JSON.stringify(stable(left)) === JSON.stringify(stable(right));
}

export class FileAgentMessageBus implements AgentMessageBus {
  readonly stateDir: string;
  private readonly messagesDir: string;
  private readonly now: () => Date;
  private readonly id: () => string;
  private readonly maxBodyChars: number;
  private readonly dispatchReleased: boolean;
  private readonly authorizeExecution: FileAgentMessageBusOptions["authorizeExecution"];

  constructor(options: FileAgentMessageBusOptions = {}) {
    this.stateDir = options.stateDir ?? join(homedir(), ".local", "state", "mishu");
    this.messagesDir = join(this.stateDir, "messages", "v1");
    this.now = options.now ?? (() => new Date());
    this.id = options.id ?? randomUUID;
    this.dispatchReleased = options.dispatchReleased === true;
    this.authorizeExecution = options.authorizeExecution;
    const ceiling = Math.min(ABSOLUTE_AGENT_HANDOFF_MAX_CHARS, Math.max(1, Math.floor(options.absoluteMaxBodyChars ?? ABSOLUTE_AGENT_HANDOFF_MAX_CHARS)));
    this.maxBodyChars = Math.min(ceiling, Math.max(1, Math.floor(options.maxBodyChars ?? DEFAULT_AGENT_HANDOFF_MAX_CHARS)));
  }

  async send(input: AgentMessageInput): Promise<AgentMessage> {
    await mkdir(this.messagesDir, { recursive: true, mode: 0o700 });
    const messageId = required(input.messageId ?? this.id(), "messageId", 200);
    if (input.handoff === undefined) throw new Error("mishu_message send requires a structured Agent Handoff; plain body is read-only legacy history");
    const handoff = normalizeHandoff(input.handoff, this.maxBodyChars);
    const authorizationRef = optional(input.authorizationRef ?? handoff.authorizationRef, "authorizationRef", 1_000);
    if (input.authorizationRef !== undefined && handoff.authorizationRef !== undefined && input.authorizationRef.trim() !== handoff.authorizationRef) {
      throw new Error("Agent Handoff Authorization Evidence mismatch");
    }
    const type: AgentMessageType = input.type ?? handoff.contactMode;
    if (type === "authorized-execution" && handoff.contactMode !== "authorized-execution") throw new Error("message type cannot upgrade Agent Handoff contact mode");
    if (handoff.contactMode === "authorized-execution" && type !== "authorized-execution") throw new Error("message type cannot downgrade an authorized-execution Agent Handoff");
    if (type === "authorized-execution" && authorizationRef === undefined) throw new Error("authorized-execution message requires Authorization Evidence");
    if (type === "authorized-execution") {
      const role = recipientRole(input.recipient);
      if (role === undefined) throw new Error("authorized-execution message requires an exact trusted Herdr pane recipient");
      if (isDevelopmentAgentRole(role) && !this.dispatchReleased) {
        throw new Error(`Dispatch Quarantine rejects authorized-execution message delivery to development role ${role}`);
      }
      if (this.authorizeExecution === undefined) throw new Error("Authentic authorization admission is unavailable for authorized-execution Agent Handoff");
      await this.authorizeExecution({
        sender: required(input.sender, "sender", 200),
        recipient: required(input.recipient, "recipient", 200),
        authorizationRef: authorizationRef!,
        requestedAction: handoff.requestedAction,
      });
    }
    const message: AgentMessage = {
      version: 1,
      messageId,
      sender: required(input.sender, "sender", 200),
      recipient: required(input.recipient, "recipient", 200),
      type,
      ...(optional(input.subject, "subject", 256) === undefined ? {} : { subject: redactContinuityText(optional(input.subject, "subject", 256)!) }),
      body: bodyFromHandoff(handoff),
      handoff,
      ...(authorizationRef === undefined ? {} : { authorizationRef: redactContinuityText(authorizationRef) }),
      ...(optional(input.replyTo, "replyTo", 200) === undefined ? {} : { replyTo: optional(input.replyTo, "replyTo", 200) }),
      createdAt: this.now().toISOString(),
      delivery: "pending",
    };
    const path = messageFile(this.messagesDir, messageId);
    try {
      await writeFile(path, `${JSON.stringify(message, null, 2)}\n`, { encoding: "utf8", mode: 0o600, flag: "wx" });
      return message;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      const existing = await this.read(path);
      if (!equalMessage(existing, message)) throw new Error(`messageId ${messageId} already exists with different content`);
      return existing;
    }
  }

  async inbox(recipient: string, options: { includeAcknowledged?: boolean } = {}): Promise<AgentMessage[]> {
    const wanted = required(recipient, "recipient", 200);
    return (await this.history({ recipient: wanted, includeAcknowledged: options.includeAcknowledged }))
      .filter((message) => options.includeAcknowledged === true || message.delivery === "pending");
  }

  async acknowledge(messageId: string, recipient: string): Promise<AgentMessage> {
    const path = messageFile(this.messagesDir, required(messageId, "messageId", 200));
    const message = await this.read(path);
    if (message.recipient !== required(recipient, "recipient", 200)) throw new Error(`message ${messageId} is not addressed to ${recipient}`);
    if (message.delivery === "acknowledged") return message;
    const updated: AgentMessage = { ...message, delivery: "acknowledged", acknowledgedAt: this.now().toISOString() };
    await atomicMessage(path, updated);
    return updated;
  }

  async history(query: MessageQuery = {}): Promise<AgentMessage[]> {
    let names: string[];
    try { names = await readdir(this.messagesDir); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw error;
    }
    const messages = await Promise.all(names.filter((name) => name.endsWith(".json")).map((name) => this.read(join(this.messagesDir, name))));
    return messages
      .filter((message) => query.sender === undefined || message.sender === query.sender)
      .filter((message) => query.recipient === undefined || message.recipient === query.recipient)
      .filter((message) => query.type === undefined || message.type === query.type)
      .filter((message) => query.includeAcknowledged !== false || message.delivery !== "acknowledged")
      .sort((left, right) => left.createdAt.localeCompare(right.createdAt) || left.messageId.localeCompare(right.messageId));
  }

  private async read(path: string): Promise<AgentMessage> {
    const parsed = JSON.parse(await readFile(path, "utf8")) as AgentMessage;
    if (parsed.version !== 1 || typeof parsed.messageId !== "string") throw new Error(`Invalid Mishu message file: ${path}`);
    return parsed;
  }
}

export interface HandoffArtifactStore {
  create(input: { projectScope: string; content: string; sourceCreatedAt: string; suggestedRange?: { offset: number; length: number } }): Promise<HandoffArtifactReference>;
  read(reference: HandoffArtifactReference, range: { offset: number; length: number }): Promise<string>;
}

export interface FileHandoffArtifactStoreOptions {
  stateDir?: string;
  now?: () => Date;
  id?: () => string;
  retentionMs?: number;
  maxArtifactBytes?: number;
}

export class FileHandoffArtifactStore implements HandoffArtifactStore {
  private readonly directory: string;
  private readonly now: () => Date;
  private readonly id: () => string;
  private readonly retentionMs: number;
  private readonly maxArtifactBytes: number;

  constructor(options: FileHandoffArtifactStoreOptions = {}) {
    const stateDir = options.stateDir ?? join(homedir(), ".local", "state", "mishu");
    this.directory = join(stateDir, "handoff-artifacts", "v1");
    this.now = options.now ?? (() => new Date());
    this.id = options.id ?? randomUUID;
    this.retentionMs = Math.max(1_000, Math.floor(options.retentionMs ?? 7 * 24 * 60 * 60_000));
    this.maxArtifactBytes = Math.max(1, Math.floor(options.maxArtifactBytes ?? 10 * 1024 * 1024));
  }

  async create(input: {
    projectScope: string;
    content: string;
    sourceCreatedAt: string;
    suggestedRange?: { offset: number; length: number };
  }): Promise<HandoffArtifactReference> {
    await mkdir(this.directory, { recursive: true, mode: 0o700 });
    const artifactId = required(this.id(), "artifactId", 200);
    const content = redactContinuityText(input.content);
    if (content === "") throw new Error("Handoff Artifact content must not be empty");
    const projectScope = await realpath(required(input.projectScope, "Project Scope", 4_096));
    const bytes = Buffer.byteLength(content, "utf8");
    if (bytes > this.maxArtifactBytes) throw new Error(`Handoff Artifact exceeds ${this.maxArtifactBytes} bytes`);
    const created = this.now();
    const sourceCreatedAt = required(input.sourceCreatedAt, "sourceCreatedAt", 100);
    const sourceTime = timestamp(sourceCreatedAt, "sourceCreatedAt");
    if (sourceTime > created.getTime() + 60_000) throw new Error("Handoff Artifact sourceCreatedAt cannot be in the future");
    const suggestedRange = input.suggestedRange === undefined ? undefined : boundedRange(input.suggestedRange);
    if (suggestedRange !== undefined && suggestedRange.offset + suggestedRange.length > bytes) {
      throw new Error("Handoff Artifact suggested range exceeds content bounds");
    }
    const sha256 = createHash("sha256").update(content).digest("hex");
    const path = join(this.directory, `${createHash("sha256").update(artifactId).digest("hex")}.artifact`);
    const reference: HandoffArtifactReference = {
      version: 1,
      artifactId,
      path,
      sha256,
      bytes,
      projectScope,
      sourceCreatedAt,
      createdAt: created.toISOString(),
      expiresAt: new Date(created.getTime() + this.retentionMs).toISOString(),
      ...(suggestedRange === undefined ? {} : { suggestedRange }),
    };
    await writeFile(path, content, { encoding: "utf8", mode: 0o600, flag: "wx" });
    return reference;
  }

  async read(reference: HandoffArtifactReference, range: { offset: number; length: number }): Promise<string> {
    const wanted = boundedRange(range);
    const trusted = artifactReference(reference);
    const root = await realpath(this.directory);
    const resolved = resolve(trusted.path);
    if (!pathInside(root, resolved)) throw new Error("Handoff Artifact path traversal is forbidden");
    const actual = await realpath(resolved);
    if (!pathInside(root, actual)) throw new Error("Handoff Artifact path escapes neutral storage");
    const sourceCreatedAt = timestamp(trusted.sourceCreatedAt, "sourceCreatedAt");
    const createdAt = timestamp(trusted.createdAt, "createdAt");
    const expiresAt = timestamp(trusted.expiresAt, "expiresAt");
    if (sourceCreatedAt > createdAt + 60_000 || expiresAt <= createdAt || expiresAt - createdAt > this.retentionMs) {
      throw new Error("Handoff Artifact retention metadata is inconsistent");
    }
    if (createdAt > this.now().getTime() + 60_000) throw new Error("Handoff Artifact createdAt is in the future");
    if (expiresAt <= this.now().getTime()) throw new Error("Handoff Artifact retention has expired");
    if (trusted.suggestedRange !== undefined && trusted.suggestedRange.offset + trusted.suggestedRange.length > trusted.bytes) {
      throw new Error("Handoff Artifact suggested range exceeds content bounds");
    }
    const info = await stat(actual);
    if (!info.isFile() || info.size !== trusted.bytes) throw new Error("Handoff Artifact metadata mismatch");
    const content = await readFile(actual);
    const hash = createHash("sha256").update(content).digest("hex");
    if (hash !== trusted.sha256) throw new Error("Handoff Artifact hash mismatch");
    if (wanted.offset > content.length || wanted.offset + wanted.length > content.length) throw new Error("Handoff Artifact range exceeds content bounds");
    return content.subarray(wanted.offset, wanted.offset + wanted.length).toString("utf8");
  }
}

function pathInside(root: string, candidate: string): boolean {
  const path = relative(root, candidate);
  return path === "" || (!path.startsWith("..") && !isAbsolute(path));
}
