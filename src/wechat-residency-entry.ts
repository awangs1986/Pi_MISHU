import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

export interface WeChatSystemdUnitOptions {
  executable: string;
  stateDir: string;
  nodePath?: string;
  user?: string;
}

function quote(value: string): string { return value.replaceAll("\\", "\\\\").replaceAll(" ", "\\x20"); }

export function renderWeChatSystemdUnit(options: WeChatSystemdUnitOptions): string {
  const executable = quote(options.executable);
  const stateDir = quote(options.stateDir);
  return `[Unit]\nDescription=Mishu WeChat Residency (Pi/Picode + Herdr)\nAfter=network-online.target\nWants=network-online.target\n\n[Service]\nType=simple\nExecStart=${executable}\nRestart=always\nRestartSec=3\nEnvironment=PICODE_MISHU_STATE_DIR=${stateDir}\nEnvironment=NODE_ENV=production\n${options.nodePath === undefined ? "" : `Environment=PATH=${quote(options.nodePath)}\n`}\n[Install]\nWantedBy=default.target\n`;
}

export interface WeChatResidencyRuntime {
  start(): Promise<void>;
  reconcile(): Promise<void>;
  stop(): Promise<void>;
}

export interface WeChatResidencyEntrypointOptions {
  manager: WeChatResidencyRuntime;
  intervalMs?: number;
  timers?: {
    setInterval(handler: () => void, delayMs: number): ReturnType<typeof setInterval>;
    clearInterval(handle: ReturnType<typeof setInterval>): void;
  };
  onReconcileError?: (error: unknown) => void | Promise<void>;
}

export class WeChatResidencyEntrypoint {
  private readonly manager: WeChatResidencyRuntime;
  private readonly intervalMs: number;
  private readonly timers: NonNullable<WeChatResidencyEntrypointOptions["timers"]>;
  private readonly onReconcileError?: (error: unknown) => void | Promise<void>;
  private timer: ReturnType<typeof setInterval> | undefined;
  private running = false;
  private stopping: Promise<void> | undefined;

  constructor(options: WeChatResidencyEntrypointOptions) {
    this.manager = options.manager;
    this.intervalMs = Math.max(1_000, options.intervalMs ?? 30_000);
    this.timers = options.timers ?? { setInterval, clearInterval };
    this.onReconcileError = options.onReconcileError;
  }

  async start(): Promise<void> {
    if (this.running) return;
    await this.manager.start();
    this.running = true;
    this.timer = this.timers.setInterval(() => {
      void this.manager.reconcile().catch(async (error) => { await this.onReconcileError?.(error); });
    }, this.intervalMs);
    this.timer.unref?.();
  }

  async stop(): Promise<void> {
    if (this.stopping !== undefined) return this.stopping;
    this.stopping = (async () => {
      if (this.timer !== undefined) this.timers.clearInterval(this.timer);
      this.timer = undefined;
      if (this.running) await this.manager.stop();
      this.running = false;
    })().finally(() => { this.stopping = undefined; });
    return this.stopping;
  }
}

export interface WeChatResidencyEntryOptions {
  writeUnit?: (content: string, path: string) => Promise<void>;
}

export class WeChatResidencyEntry {
  private readonly write: (content: string, path: string) => Promise<void>;
  constructor(options: WeChatResidencyEntryOptions = {}) {
    this.write = options.writeUnit ?? (async (content, path) => {
      await mkdir(dirname(path), { recursive: true, mode: 0o700 });
      await writeFile(path, content, { encoding: "utf8", mode: 0o600 });
    });
  }

  async writeUnitFile(options: WeChatSystemdUnitOptions): Promise<string> {
    const path = join(options.stateDir, "systemd", "mishu-wechatd.service");
    await this.write(renderWeChatSystemdUnit(options), path);
    return path;
  }
}
