import { homedir } from "node:os";
import { join } from "node:path";

export type WeChatResidencyState = "stopped" | "starting" | "polling" | "degraded" | "auth_suspected" | "auth_expired";

export interface WeChatResidencyStatus {
  state: WeChatResidencyState;
  chatSessionId: string;
  pollAuthorityId: string;
  leaseOwnerId?: string;
  lastHealthyAt?: string;
  checkedAt: string;
  restartCount: number;
  replacedSessionId?: string;
}

export interface WeChatResidencyAdapter {
  start(input: { chatSessionId: string; pollAuthorityId: string }): Promise<void>;
  stop(): Promise<void>;
  status(): Promise<{ state: WeChatResidencyState; leaseOwnerId?: string; lastHealthyAt?: string }>;
}

export interface WeChatResidencyPersistedState {
  version: 1;
  chatSessionId: string;
  pollAuthorityId: string;
  replacedSessionId?: string;
  updatedAt: string;
}

export interface WeChatResidencyStateStore {
  load(): Promise<WeChatResidencyPersistedState | undefined>;
  save(state: WeChatResidencyPersistedState): Promise<void>;
}

export interface WeChatResidencyManagerOptions {
  pollAuthorityId: string;
  chatSessionId: string;
  staleAfterMs?: number;
  now?: () => number;
  store?: WeChatResidencyStateStore;
  replacementChat?: { replacedSessionId: string; reason: string };
}

export class FileWeChatResidencyStateStore implements WeChatResidencyStateStore {
  private readonly path: string;
  constructor(stateDir = join(homedir(), ".local", "state", "mishu")) { this.path = join(stateDir, "wechat", "residency-v1.json"); }
  async load(): Promise<WeChatResidencyPersistedState | undefined> {
    try {
      const value = JSON.parse(await (await import("node:fs/promises")).readFile(this.path, "utf8")) as WeChatResidencyPersistedState;
      return value.version === 1 && typeof value.chatSessionId === "string" && typeof value.pollAuthorityId === "string" ? value : undefined;
    } catch { return undefined; }
  }
  async save(state: WeChatResidencyPersistedState): Promise<void> {
    const fs = await import("node:fs/promises");
    await fs.mkdir(join(this.path, ".."), { recursive: true, mode: 0o700 });
    const temp = `${this.path}.${process.pid}.tmp`;
    await fs.writeFile(temp, `${JSON.stringify(state, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
    await fs.rename(temp, this.path);
  }
}

export class WeChatResidencyManager {
  private readonly adapter: WeChatResidencyAdapter;
  private readonly pollAuthorityId: string;
  private readonly chatSessionId: string;
  private readonly staleAfterMs: number;
  private readonly now: () => number;
  private readonly store?: WeChatResidencyStateStore;
  private readonly replacedSessionId?: string;
  private running = false;
  private restartCount = 0;
  private lastStatus: WeChatResidencyStatus;
  private operation: Promise<void> | undefined;

  constructor(adapter: WeChatResidencyAdapter, options: WeChatResidencyManagerOptions) {
    this.adapter = adapter;
    this.pollAuthorityId = options.pollAuthorityId.trim();
    this.chatSessionId = options.chatSessionId.trim();
    if (this.pollAuthorityId === "" || this.chatSessionId === "") throw new Error("WeChat residency requires pollAuthorityId and chatSessionId");
    this.staleAfterMs = Math.max(1, options.staleAfterMs ?? 60_000);
    this.now = options.now ?? Date.now;
    this.store = options.store;
    this.replacedSessionId = options.replacementChat?.replacedSessionId;
    this.lastStatus = { state: "stopped", chatSessionId: this.chatSessionId, pollAuthorityId: this.pollAuthorityId, checkedAt: new Date(this.now()).toISOString(), restartCount: 0, ...(this.replacedSessionId === undefined ? {} : { replacedSessionId: this.replacedSessionId }) };
  }

  async start(): Promise<void> {
    if (this.running) return;
    if (this.operation !== undefined) return this.operation;
    this.operation = (async () => {
      this.lastStatus = { ...this.lastStatus, state: "starting", checkedAt: new Date(this.now()).toISOString() };
      const persisted = await this.store?.load();
      if (persisted?.pollAuthorityId !== undefined && persisted.pollAuthorityId !== this.pollAuthorityId) throw new Error(`known-good WeChat residency belongs to ${persisted.pollAuthorityId}`);
      await this.adapter.start({ chatSessionId: this.chatSessionId, pollAuthorityId: this.pollAuthorityId });
      const status = await this.adapter.status();
      if (status.leaseOwnerId !== undefined && status.leaseOwnerId !== this.pollAuthorityId) throw new Error(`Poll Authority lease belongs to ${status.leaseOwnerId}`);
      this.running = true;
      this.lastStatus = { state: status.state, chatSessionId: this.chatSessionId, pollAuthorityId: this.pollAuthorityId, ...(status.leaseOwnerId === undefined ? {} : { leaseOwnerId: status.leaseOwnerId }), ...(status.lastHealthyAt === undefined ? {} : { lastHealthyAt: status.lastHealthyAt }), checkedAt: new Date(this.now()).toISOString(), restartCount: this.restartCount, ...(this.replacedSessionId === undefined ? {} : { replacedSessionId: this.replacedSessionId }) };
      await this.store?.save({ version: 1, chatSessionId: this.chatSessionId, pollAuthorityId: this.pollAuthorityId, ...(this.replacedSessionId === undefined ? {} : { replacedSessionId: this.replacedSessionId }), updatedAt: new Date(this.now()).toISOString() });
    })().finally(() => { this.operation = undefined; });
    return this.operation;
  }

  async reconcile(): Promise<void> {
    const status = await this.adapter.status();
    const lastHealthy = status.lastHealthyAt === undefined ? 0 : Date.parse(status.lastHealthyAt);
    const stale = !Number.isFinite(lastHealthy) || this.now() - lastHealthy > this.staleAfterMs;
    const leaseMismatch = status.leaseOwnerId !== undefined && status.leaseOwnerId !== this.pollAuthorityId;
    this.lastStatus = { ...this.lastStatus, state: status.state, checkedAt: new Date(this.now()).toISOString(), ...(status.leaseOwnerId === undefined ? {} : { leaseOwnerId: status.leaseOwnerId }), ...(status.lastHealthyAt === undefined ? {} : { lastHealthyAt: status.lastHealthyAt }) };
    if (!this.running || leaseMismatch || status.state === "auth_suspected" || status.state === "auth_expired" || !stale) {
      if (leaseMismatch) throw new Error(`Poll Authority lease belongs to ${status.leaseOwnerId}`);
      return;
    }
    await this.adapter.stop();
    this.running = false;
    this.restartCount += 1;
    await this.start();
  }

  async stop(): Promise<void> {
    if (!this.running) return;
    await this.adapter.stop();
    this.running = false;
    this.lastStatus = { ...this.lastStatus, state: "stopped", checkedAt: new Date(this.now()).toISOString() };
  }

  async status(): Promise<WeChatResidencyStatus> {
    const live = await this.adapter.status();
    this.lastStatus = { ...this.lastStatus, state: live.state, checkedAt: new Date(this.now()).toISOString(), ...(live.leaseOwnerId === undefined ? {} : { leaseOwnerId: live.leaseOwnerId }), ...(live.lastHealthyAt === undefined ? {} : { lastHealthyAt: live.lastHealthyAt }) };
    return { ...this.lastStatus };
  }
}
