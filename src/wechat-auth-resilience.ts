export type AuthFailureKind = "network" | "server" | "rate-limited" | "unknown" | "auth-expired";
export type AuthState = "polling" | "degraded" | "auth_suspected" | "auth_expired";

export interface AuthFailure {
  kind: AuthFailureKind;
  detail: string;
}

export interface AuthProbeResult {
  kind: "healthy" | "auth-expired" | "network" | "server" | "rate-limited" | "unknown";
}

export interface AuthDecision {
  state: AuthState;
  requiresQr: boolean;
  probeCount: number;
  detail: string;
}

export interface WeChatAuthResilienceOptions {
  probe: () => Promise<AuthProbeResult>;
  maxProbes?: number;
}

export class WeChatAuthResilience {
  private readonly probe: () => Promise<AuthProbeResult>;
  private readonly maxProbes: number;
  private state: AuthState = "polling";
  private probeCount = 0;

  constructor(options: WeChatAuthResilienceOptions) {
    this.probe = options.probe;
    this.maxProbes = Math.max(3, Math.floor(options.maxProbes ?? 3));
  }

  async observe(failure: AuthFailure): Promise<AuthDecision> {
    if (failure.kind === "auth-expired") {
      this.state = "auth_suspected";
      this.probeCount = 0;
      return this.decision("iLink authentication requires independent confirmation");
    }
    this.state = "degraded";
    return this.decision(`Recoverable iLink failure: ${failure.detail}`);
  }

  async confirm(): Promise<AuthDecision> {
    if (this.state !== "auth_suspected" && this.state !== "auth_expired") return this.decision("Authentication confirmation is not pending");
    if (this.state === "auth_expired") return this.decision("Authentication loss is confirmed");
    this.probeCount += 1;
    let result: AuthProbeResult;
    try {
      result = await this.probe();
    } catch (error) {
      this.state = "degraded";
      return this.decision(`Authentication probe was inconclusive: ${error instanceof Error ? error.message : String(error)}`);
    }
    if (result.kind === "healthy") {
      this.state = "polling";
      this.probeCount = 0;
      return this.decision("Known-good authentication restored");
    }
    if (result.kind === "auth-expired" && this.probeCount >= this.maxProbes) {
      this.state = "auth_expired";
      return this.decision("Independent probes confirmed authentication loss");
    }
    this.state = "auth_suspected";
    return this.decision(result.kind === "auth-expired" ? "Authentication remains suspected" : "Authentication probe was inconclusive");
  }

  restoreKnownGood(): AuthDecision { this.state = "polling"; this.probeCount = 0; return this.decision("Known-good authentication restored"); }
  status(): AuthDecision { return this.decision("Current authentication resilience state"); }

  private decision(detail: string): AuthDecision {
    return { state: this.state, requiresQr: this.state === "auth_expired", probeCount: this.probeCount, detail };
  }
}
