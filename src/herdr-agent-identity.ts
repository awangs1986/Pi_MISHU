import { randomUUID } from "node:crypto";
import { mkdir, open, readFile, realpath, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

export type HerdrAgentRole =
  | "primary-secretary"
  | "secretary-improvement"
  | "wechat-secretary"
  | "company-advisor"
  | "company-tester"
  | "company-tester-2"
  | "company-maintainer"
  | "advanced-technical-expert"
  | "network-administrator"
  | "picode-development"
  | "picode-development-2"
  | "picode-improvement"
  | "gt7website"
  | "v3android"
  | "documentation"
  | "pulse-gs"
  | "temporary-secretary";

export interface HerdrRoleProfile {
  role: HerdrAgentRole;
  workspaceId: string;
  displayName: string;
  roleInstruction: string;
  projectScope?: string;
}

const PROFILES: HerdrRoleProfile[] = [
  { role: "primary-secretary", workspaceId: "native", displayName: "Mishu (native)", roleInstruction: "我是主秘书 Mishu，只负责协调、监督、授权边界和汇报，不亲自执行具体开发或运维。" },
  { role: "primary-secretary", workspaceId: "wA", displayName: "Mishu", roleInstruction: "我是主秘书 Mishu，只负责协调、监督、授权边界和汇报，不亲自执行具体开发或运维。" },
  { role: "secretary-improvement", workspaceId: "wB", displayName: "秘书改进", roleInstruction: "我是秘书改进，不是主秘书 Mishu；我只负责经授权的秘书系统开发与验证。", projectScope: "/home/example/mishu-dev" },
  { role: "wechat-secretary", workspaceId: "w11", displayName: "微信秘书", roleInstruction: "我是微信秘书，不是主秘书 Mishu；我只负责 Owner Sender 会话、路由和低噪声进度。" },
  { role: "company-advisor", workspaceId: "wK", displayName: "公司顾问", roleInstruction: "我是公司顾问，只提供咨询、架构与决策评估，不写开发代码或执行运维。" },
  { role: "company-tester", workspaceId: "wJ", displayName: "公司测试员", roleInstruction: "我是公司测试员，只执行测试、验证与报告，不擅自修改开发实现。", projectScope: "/home/example/mishu-qa" },
  { role: "company-tester", workspaceId: "wQ", displayName: "公司测试员 Windows", roleInstruction: "我是公司测试员，只执行 Windows 测试、验证与报告，不擅自修改开发实现。" },
  { role: "company-tester-2", workspaceId: "wP", displayName: "公司测试员2", roleInstruction: "我是公司测试员2，只执行独立测试、验证与报告，不擅自修改开发实现。" },
  { role: "company-maintainer", workspaceId: "wN", displayName: "公司维修员", roleInstruction: "我是公司维修员，只处理环境、依赖、工具链和底层维护。" },
  { role: "advanced-technical-expert", workspaceId: "wM", displayName: "高级技术专家", roleInstruction: "我是高级技术专家，只负责经授权的高难度算法、底层核心攻坚与疑难诊断。" },
  { role: "network-administrator", workspaceId: "wW", displayName: "网络管理员", roleInstruction: "我是网络管理员，只处理网络、主机、部署通道与基础设施。" },
  { role: "picode-development", workspaceId: "w2", displayName: "PICODE开发", roleInstruction: "我是 PICODE开发，只负责经授权的 Picode 核心框架开发。" },
  { role: "picode-development-2", workspaceId: "wR", displayName: "PICODE开发2", roleInstruction: "我是 PICODE开发2，只负责独立的 Picode 核心框架开发线。" },
  { role: "picode-improvement", workspaceId: "wV", displayName: "PICODE改进", roleInstruction: "我是 PICODE改进，只负责经授权的 Picode 改进工作。" },
  { role: "gt7website", workspaceId: "w7", displayName: "gt7website", roleInstruction: "我是 gt7website，只负责网站业务、F1 股市和对应生产交付。", projectScope: "/example/storage/otherproject/gt7website" },
  { role: "v3android", workspaceId: "w8", displayName: "v3android", roleInstruction: "我是 v3android，只负责 Android 端应用与端侧能力。" },
  { role: "documentation", workspaceId: "w12", displayName: "文档", roleInstruction: "我是文档 Agent，只负责文档整理与交付。" },
  { role: "pulse-gs", workspaceId: "wZ", displayName: "pulse.GS", roleInstruction: "我是 pulse.GS Agent，只负责 pulse.GS 项目工作。", projectScope: "/example/storage/godot project/pulse.GS" },
];

export class HerdrRoleRegistry {
  private readonly byWorkspace: Map<string, HerdrRoleProfile>;

  constructor(profiles: HerdrRoleProfile[]) {
    this.byWorkspace = new Map(profiles.map((profile) => [profile.workspaceId, { ...profile }]));
  }

  resolve(workspaceId: string, paneId: string): HerdrRoleProfile {
    const escapedWorkspace = workspaceId.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
    if (!new RegExp(`^${escapedWorkspace}:p[1-9]\\d*$`, "u").test(paneId)) throw new Error(`Herdr pane ${paneId} does not belong to workspace ${workspaceId}`);
    const profile = this.byWorkspace.get(workspaceId);
    if (profile === undefined) throw new Error(`No trusted Herdr Agent role is registered for workspace ${workspaceId}`);
    return { ...profile };
  }

  list(): HerdrRoleProfile[] { return [...this.byWorkspace.values()].map((profile) => ({ ...profile })); }
}

export const DEFAULT_HERDR_ROLE_REGISTRY = new HerdrRoleRegistry(PROFILES);

export interface HerdrAgentIdentityClaim {
  workspaceId: string;
  paneId: string;
  sessionId: string;
  sessionFile?: string;
  pid: number;
}

export interface HerdrAgentRuntimeIdentity extends HerdrAgentIdentityClaim {
  version: 1;
  role: HerdrAgentRole;
  bindingId: string;
  epoch: number;
  boundAt: string;
  projectScope?: string;
}

interface SessionOrigin {
  role: HerdrAgentRole;
  workspaceId: string;
  paneId: string;
  firstBoundAt: string;
}

interface IdentityStateV1 {
  version: 1;
  epochs: Record<string, number>;
  sessions: Record<string, SessionOrigin>;
  active: Record<string, HerdrAgentRuntimeIdentity>;
}

function emptyState(): IdentityStateV1 { return { version: 1, epochs: {}, sessions: {}, active: {} }; }
function locationKey(value: Pick<HerdrAgentRuntimeIdentity, "role" | "workspaceId" | "paneId">): string { return `${value.role}\u0000${value.workspaceId}\u0000${value.paneId}`; }
function sameLocation(left: Pick<HerdrAgentRuntimeIdentity, "role" | "workspaceId" | "paneId">, right: Pick<HerdrAgentRuntimeIdentity, "role" | "workspaceId" | "paneId">): boolean {
  return left.role === right.role && left.workspaceId === right.workspaceId && left.paneId === right.paneId;
}

async function atomicWrite(path: string, content: string): Promise<void> {
  const temporary = `${path}.${process.pid}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, content, { encoding: "utf8", mode: 0o600 });
    await rename(temporary, path);
  } catch (error) {
    await rm(temporary, { force: true }).catch(() => undefined);
    throw error;
  }
}

export interface HerdrAgentIdentityStore {
  read(): Promise<IdentityStateV1>;
  update<T>(mutate: (state: IdentityStateV1) => T | Promise<T>): Promise<T>;
}

export class FileHerdrAgentIdentityStore implements HerdrAgentIdentityStore {
  private readonly directory: string;
  private readonly path: string;
  private readonly lockPath: string;

  constructor(stateDir: string) {
    this.directory = join(stateDir, "agent-identity");
    this.path = join(this.directory, "bindings-v1.json");
    this.lockPath = join(this.directory, "bindings-v1.lock");
  }

  async read(): Promise<IdentityStateV1> {
    try {
      const value = JSON.parse(await readFile(this.path, "utf8")) as Partial<IdentityStateV1>;
      if (value.version !== 1) throw new Error("Unsupported Herdr Agent identity state version");
      return { version: 1, epochs: value.epochs ?? {}, sessions: value.sessions ?? {}, active: value.active ?? {} };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return emptyState();
      throw error;
    }
  }

  async update<T>(mutate: (state: IdentityStateV1) => T | Promise<T>): Promise<T> {
    await mkdir(this.directory, { recursive: true, mode: 0o700 });
    const lock = await this.acquireLock();
    try {
      const state = await this.read();
      const result = await mutate(state);
      await atomicWrite(this.path, `${JSON.stringify(state, null, 2)}\n`);
      return result;
    } finally {
      await lock.close().catch(() => undefined);
      await rm(this.lockPath, { force: true });
    }
  }

  private async acquireLock(): Promise<Awaited<ReturnType<typeof open>>> {
    const startedAt = Date.now();
    for (;;) {
      try {
        const handle = await open(this.lockPath, "wx", 0o600);
        await handle.writeFile(`${process.pid}\n`, "utf8");
        return handle;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
        const ownerPid = Number.parseInt(await readFile(this.lockPath, "utf8").catch(() => ""), 10);
        if (Number.isSafeInteger(ownerPid) && ownerPid > 0 && !processAlive(ownerPid)) {
          await rm(this.lockPath, { force: true });
          continue;
        }
        if (Date.now() - startedAt >= 2_000) throw new Error("Timed out acquiring Herdr Agent identity lock");
        await new Promise<void>((resolve) => setTimeout(resolve, 20));
      }
    }
  }
}

export interface HerdrAgentIdentityAuthorityOptions {
  pidAlive?: (pid: number) => boolean;
  newBindingId?: () => string;
  now?: () => Date;
}

function processAlive(pid: number): boolean {
  try { process.kill(pid, 0); return true; }
  catch (error) { return (error as NodeJS.ErrnoException).code === "EPERM"; }
}

export class HerdrAgentIdentityAuthority {
  private readonly store: HerdrAgentIdentityStore;
  private readonly registry: HerdrRoleRegistry;
  private readonly pidAlive: (pid: number) => boolean;
  private readonly newBindingId: () => string;
  private readonly now: () => Date;

  constructor(store: HerdrAgentIdentityStore, registry: HerdrRoleRegistry = DEFAULT_HERDR_ROLE_REGISTRY, options: HerdrAgentIdentityAuthorityOptions = {}) {
    this.store = store;
    this.registry = registry;
    this.pidAlive = options.pidAlive ?? processAlive;
    this.newBindingId = options.newBindingId ?? randomUUID;
    this.now = options.now ?? (() => new Date());
  }

  async claim(claim: HerdrAgentIdentityClaim, previous?: HerdrAgentRuntimeIdentity): Promise<HerdrAgentRuntimeIdentity> {
    const profile = this.registry.resolve(claim.workspaceId.trim(), claim.paneId.trim());
    const projectScope = profile.projectScope === undefined ? undefined : await realpath(profile.projectScope).catch((error: unknown) => {
      // Workspace roots may be provisioned after identity binding; retain the
      // canonical configured path until then (admission will canonicalize when present).
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return profile.projectScope!;
      throw error;
    });
    const sessionId = claim.sessionId.trim();
    if (sessionId === "") throw new Error("Herdr Agent identity requires a Pi Session ID");
    if (!Number.isSafeInteger(claim.pid) || claim.pid <= 0) throw new Error("Herdr Agent identity pid must be a positive integer");
    const trusted = { ...claim, workspaceId: profile.workspaceId, paneId: claim.paneId.trim(), sessionId, role: profile.role };

    return this.store.update((state) => {
      const origin = state.sessions[sessionId];
      if (origin !== undefined && !sameLocation(origin, trusted)) {
        throw new Error(`Pi Session ${sessionId} already belongs to ${origin.role} at ${origin.workspaceId}/${origin.paneId}`);
      }
      const key = locationKey(trusted);
      const active = state.active[key];
      if (previous !== undefined) {
        if (!sameLocation(previous, trusted) || previous.pid !== claim.pid) throw new Error("Herdr Agent Session rotation cannot change role, location, or writer process");
        if (active?.bindingId !== previous.bindingId || active.epoch !== previous.epoch) throw new Error("Herdr Agent identity is stale and cannot rotate the Session");
      } else if (active !== undefined && this.pidAlive(active.pid)) {
        throw new Error(`${profile.role} at ${profile.workspaceId}/${trusted.paneId} already has a live writer pid=${active.pid}`);
      }

      const boundAt = this.now().toISOString();
      state.sessions[sessionId] ??= { role: profile.role, workspaceId: profile.workspaceId, paneId: trusted.paneId, firstBoundAt: boundAt };
      const epoch = (state.epochs[key] ?? 0) + 1;
      state.epochs[key] = epoch;
      const binding: HerdrAgentRuntimeIdentity = {
        version: 1,
        ...claim,
        workspaceId: profile.workspaceId,
        paneId: trusted.paneId,
        sessionId,
        role: profile.role,
        bindingId: this.newBindingId(),
        epoch,
        boundAt,
        ...(projectScope === undefined ? {} : { projectScope }),
      };
      state.active[key] = binding;
      return binding;
    });
  }

  async release(binding: HerdrAgentRuntimeIdentity): Promise<void> {
    await this.store.update((state) => {
      const active = state.active[locationKey(binding)];
      if (active?.bindingId === binding.bindingId && active.epoch === binding.epoch) delete state.active[locationKey(binding)];
    });
  }

  async verify(binding: HerdrAgentRuntimeIdentity): Promise<boolean> {
    const active = (await this.store.read()).active[locationKey(binding)];
    return active?.bindingId === binding.bindingId
      && active.epoch === binding.epoch
      && active.sessionId === binding.sessionId
      && active.pid === binding.pid
      && active.role === binding.role
      && active.workspaceId === binding.workspaceId
      && active.paneId === binding.paneId
      && active.projectScope === binding.projectScope;
  }

  async resolve(workspaceId: string, paneId: string): Promise<HerdrAgentRuntimeIdentity | undefined> {
    const profile = this.registry.resolve(workspaceId, paneId);
    const active = (await this.store.read()).active[locationKey({ role: profile.role, workspaceId, paneId })];
    if (active === undefined || !this.pidAlive(active.pid)) return undefined;
    return structuredClone(active);
  }
}
