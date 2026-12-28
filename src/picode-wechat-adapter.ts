export interface PicodePollStatus {
  state: "stopped" | "starting" | "polling" | "degraded" | "auth_expired";
  leaseOwnerId?: string;
  lastPollAt?: string;
  lastError?: string;
}

export interface PicodeSendInput {
  clientId: string;
  text: string;
  contextToken?: string;
}

export interface PicodeSendAcceptance {
  accepted: boolean;
  clientId: string;
}

/**
 * Picode-owned runtime boundary. Its implementation remains responsible for
 * Account Vault access, token lease mechanics, iLink protocol, and Guard.
 */
export interface PicodeWeChatInbound {
  messageId: string;
  senderId: string;
  text: string;
  contextToken?: string;
}

export interface PicodeWeChatRuntime {
  acquirePollAuthority(ownerId: string): Promise<{ ownerId: string }>;
  releasePollAuthority(ownerId: string): Promise<void>;
  startPolling(): Promise<void>;
  stopPolling(): Promise<void>;
  sendText(input: PicodeSendInput): Promise<PicodeSendAcceptance>;
  status(): Promise<PicodePollStatus>;
  setInboundHandler?(handler: (message: PicodeWeChatInbound) => void | Promise<void>): void;
  probeAuthentication?(): Promise<"healthy" | "auth-expired" | "network" | "server" | "rate-limited" | "unknown">;
  ownerSenderAliases?(): string[] | Promise<string[]>;
}

export interface PicodeWeChatTransport {
  acquirePollAuthority(ownerId: string): Promise<{ ownerId: string }>;
  releasePollAuthority(ownerId: string): Promise<void>;
  startPolling(): Promise<void>;
  stopPolling(): Promise<void>;
  sendText(input: PicodeSendInput): Promise<PicodeSendAcceptance>;
  status(): Promise<PicodePollStatus>;
  setInboundHandler?(handler: (message: PicodeWeChatInbound) => void | Promise<void>): void;
  probeAuthentication?(): Promise<"healthy" | "auth-expired" | "network" | "server" | "rate-limited" | "unknown">;
}

/** Construct the Mishu transport without touching Picode or acquiring a lease. */
export function createLazyPicodeWeChatTransport(createRuntime: () => PicodeWeChatRuntime | Promise<PicodeWeChatRuntime>): PicodeWeChatTransport {
  let runtime: PicodeWeChatRuntime | undefined;
  let pendingRuntime: Promise<PicodeWeChatRuntime> | undefined;
  let inboundHandler: ((message: PicodeWeChatInbound) => void | Promise<void>) | undefined;
  const getRuntime = async (): Promise<PicodeWeChatRuntime> => {
    if (runtime !== undefined) return runtime;
    pendingRuntime ??= Promise.resolve(createRuntime()).then((created) => { runtime = created; if (inboundHandler !== undefined) runtime.setInboundHandler?.(inboundHandler); return created; });
    return pendingRuntime;
  };
  return {
    acquirePollAuthority: async (ownerId) => (await getRuntime()).acquirePollAuthority(ownerId),
    releasePollAuthority: async (ownerId) => (await getRuntime()).releasePollAuthority(ownerId),
    startPolling: async () => (await getRuntime()).startPolling(),
    stopPolling: async () => (await getRuntime()).stopPolling(),
    sendText: async (input) => (await getRuntime()).sendText(input),
    status: async () => (await getRuntime()).status(),
    setInboundHandler(handler) { inboundHandler = handler; if (runtime !== undefined) runtime.setInboundHandler?.(handler); },
    probeAuthentication: async () => (await getRuntime()).probeAuthentication?.() ?? "unknown",
  };
}

export interface PicodeAccountCredentials {
  accountId: string;
  token: string;
  baseUrl: string;
  userId: string;
}

export interface PicodeIlinkClient {
  getUpdates(credentials: PicodeAccountCredentials, syncBuf: string, signal?: AbortSignal): Promise<{ syncBuf: string; messages: PicodeWeChatInbound[] }>;
  sendText(credentials: PicodeAccountCredentials, input: { peerId: string; text: string; contextToken?: string; clientId?: string }): Promise<void>;
}

export interface PicodeTokenLeaseHandle { release(): void | Promise<void>; }
export interface PicodeAccountVault { credentials(): PicodeAccountCredentials; }
export interface PicodeGuardPort { assertWeChatTransportAllowed(): void; }
export interface PicodeWeChatRuntimeFactoryOptions {
  client: PicodeIlinkClient;
  accountVault: PicodeAccountVault;
  tokenLease: { acquire(token: string): PicodeTokenLeaseHandle };
  guard?: PicodeGuardPort;
  ownerSenderId: string;
  ownerSenderAliases?: () => string[];
  /** Picode-bound transport peer; distinct from Mishu's logical Owner Sender. */
  outboundPeerId?: () => string;
  contextToken?: () => string | undefined;
  readSyncBuf?: () => Promise<string>;
  writeSyncBuf?: (syncBuf: string) => Promise<void>;
  onError?: (error: Error) => void;
}

/**
 * Mishu-side wrapper around Picode-owned Account Vault, token lease, iLink
 * client and Guard. The protocol implementation remains entirely in Picode.
 */
export function createPicodeWeChatRuntime(options: PicodeWeChatRuntimeFactoryOptions): PicodeWeChatRuntime {
  let lease: PicodeTokenLeaseHandle | undefined;
  let running = false;
  let controller: AbortController | undefined;
  let loop: Promise<void> | undefined;
  let inboundHandler: ((message: PicodeWeChatInbound) => void | Promise<void>) | undefined;
  let syncBuf = "";
  let lastHealthyAt: string | undefined;
  let lastError: string | undefined;
  let leaseOwnerId: string | undefined;
  let authenticationExpired = false;
  const readCursor = async (): Promise<string> => options.readSyncBuf === undefined ? syncBuf : await options.readSyncBuf();
  const writeCursor = async (next: string): Promise<void> => { syncBuf = next; await options.writeSyncBuf?.(next); };
  const report = (cause: unknown): void => { const error = cause instanceof Error ? cause : new Error(String(cause)); lastError = error.message; options.onError?.(error); };
  return {
    async acquirePollAuthority(ownerId) {
      if (leaseOwnerId !== undefined) { if (leaseOwnerId !== ownerId) throw new Error(`Poll Authority lease belongs to ${leaseOwnerId}`); return { ownerId }; }
      options.guard?.assertWeChatTransportAllowed();
      const acquired = options.tokenLease.acquire(options.accountVault.credentials().token);
      lease = acquired;
      leaseOwnerId = ownerId;
      return { ownerId };
    },
    async releasePollAuthority(ownerId) {
      if (leaseOwnerId !== ownerId || lease === undefined) return;
      const ownedLease = lease;
      lease = undefined;
      leaseOwnerId = undefined;
      await ownedLease.release();
    },
    async startPolling() {
      if (loop !== undefined) return;
      if (leaseOwnerId === undefined) throw new Error("Poll Authority must be acquired before polling");
      controller = new AbortController();
      const signal = controller.signal;
      running = true;
      loop = (async () => {
        syncBuf = await readCursor();
        while (!signal.aborted) {
          try {
            const update = await options.client.getUpdates(options.accountVault.credentials(), syncBuf, signal);
            if (signal.aborted) break;
            for (const message of update.messages) await inboundHandler?.(message);
            syncBuf = update.syncBuf;
            await writeCursor(syncBuf);
            lastHealthyAt = new Date().toISOString();
            lastError = undefined;
          } catch (cause) {
            if (signal.aborted) break;
            report(cause);
            if (cause instanceof Error && (cause.name === "IlinkSessionExpiredError" || /(?:ret|errcode)=-14|session expired/iu.test(cause.message))) {
              authenticationExpired = true;
              break;
            }
            await new Promise<void>((resolve) => setTimeout(resolve, 2_000));
          }
        }
      })().finally(() => { running = false; loop = undefined; controller = undefined; });
    },
    async stopPolling() { controller?.abort(); await loop; },
    async sendText(input) {
      if (!running || leaseOwnerId === undefined) throw new Error("WeChat transport is not running");
      options.guard?.assertWeChatTransportAllowed();
      const credentials = options.accountVault.credentials();
      await options.client.sendText(credentials, { peerId: options.outboundPeerId?.() ?? options.ownerSenderId, text: input.text, clientId: input.clientId, contextToken: input.contextToken ?? options.contextToken?.() });
      return { accepted: true, clientId: input.clientId };
    },
    async status() { return { state: authenticationExpired ? "auth_expired" : lastError !== undefined ? "degraded" : running ? "polling" : "stopped", ...(leaseOwnerId === undefined ? {} : { leaseOwnerId }), ...(lastHealthyAt === undefined ? {} : { lastPollAt: lastHealthyAt }), ...(lastError === undefined ? {} : { lastError }) }; },
    setInboundHandler(handler) { inboundHandler = handler; },
    ownerSenderAliases() { return options.ownerSenderAliases?.() ?? []; },
    async probeAuthentication() {
      try {
        await options.client.getUpdates(options.accountVault.credentials(), await readCursor());
        authenticationExpired = false;
        return "healthy";
      } catch (cause) {
        const message = cause instanceof Error ? cause.message : String(cause);
        if (cause instanceof Error && (cause.name === "IlinkSessionExpiredError" || /(?:ret|errcode)=-14|session expired/iu.test(message))) return "auth-expired";
        if (/HTTP 5\d\d/iu.test(message)) return "server";
        if (/429|rate.?limit/iu.test(message)) return "rate-limited";
        if (/network|fetch|timeout|ECONN|ENOTFOUND/iu.test(message)) return "network";
        return "unknown";
      }
    },
  };
}

export interface PicodeWeChatAdapterOptions {
  ownerId: string;
}

export class PicodeWeChatAdapter {
  private readonly transport: PicodeWeChatTransport;
  private readonly ownerId: string;
  private running = false;
  private lease = false;

  constructor(transport: PicodeWeChatTransport, options: PicodeWeChatAdapterOptions) {
    this.transport = transport;
    this.ownerId = options.ownerId.trim();
    if (this.ownerId === "") throw new Error("Poll Authority ownerId must not be empty");
  }

  async startTransport(): Promise<void> {
    if (this.running) return;
    const acquired = await this.transport.acquirePollAuthority(this.ownerId);
    if (acquired.ownerId !== this.ownerId) throw new Error(`Poll Authority lease was granted to ${acquired.ownerId}`);
    this.lease = true;
    try {
      await this.transport.startPolling();
      this.running = true;
    } catch (error) {
      await this.release().catch(() => undefined);
      throw error;
    }
  }

  async stopTransport(): Promise<void> {
    if (this.running) await this.transport.stopPolling();
    this.running = false;
    await this.release();
  }

  async sendText(input: PicodeSendInput): Promise<PicodeSendAcceptance> {
    if (!this.running) throw new Error("WeChat transport is not running");
    const result = await this.transport.sendText(input);
    if (!result.accepted) throw new Error(`iLink did not accept outbound message ${input.clientId}`);
    return result;
  }

  readHeartbeat(): Promise<PicodePollStatus> { return this.transport.status(); }
  status(): Promise<PicodePollStatus> { return this.transport.status(); }
  async probeAuthentication(): Promise<"healthy" | "auth-expired" | "network" | "server" | "rate-limited" | "unknown"> { return this.transport.probeAuthentication?.() ?? "unknown"; }
  isRunning(): boolean { return this.running; }

  private async release(): Promise<void> {
    if (!this.lease) return;
    this.lease = false;
    await this.transport.releasePollAuthority(this.ownerId);
  }
}
