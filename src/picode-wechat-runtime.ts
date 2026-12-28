import { join } from "node:path";
import type { MishuConfig } from "./config.ts";
import { createPicodeWeChatRuntime, type PicodeWeChatRuntime } from "./picode-wechat-adapter.ts";

interface PicodeResult<T> { ok: boolean; value?: T; error?: { message: string }; }
interface PicodeWeixinState {
  accountRefId?: string;
  ilinkAccountId?: string;
  ilinkUserId?: string;
  syncBuf: string;
  contextTokens?: Record<string, string>;
  allowedUserIds?: string[];
}

export interface DefaultPicodeWeChatRuntimeOptions {
  picodeRoot?: string;
}

function assertResult(result: PicodeResult<unknown>, operation: string): void {
  if (!result.ok) throw new Error(`${operation}: ${result.error?.message ?? "unknown Picode error"}`);
}

function expectResult<T>(result: PicodeResult<T>, operation: string): T {
  assertResult(result, operation);
  if (result.value === undefined) throw new Error(`${operation}: Picode returned no value`);
  return result.value;
}

/**
 * Lazy production factory. Dynamic imports are intentionally inside this
 * function so loading Mishu never opens Account Vault or touches a poll lease.
 */
export async function createDefaultPicodeWeChatRuntime(
  config: MishuConfig,
  options: DefaultPicodeWeChatRuntimeOptions = {},
): Promise<PicodeWeChatRuntime> {
  const root = options.picodeRoot ?? process.env["PICODE_PACKAGE_ROOT"]?.trim();
  if (root === undefined || root === "") throw new Error("PICODE_PACKAGE_ROOT is required for WeChat residency");
  const [runtimeModule, clientModule, leaseModule, stateModule, manifestModule, capabilitiesModule] = await Promise.all([
    import(join(root, "src", "extension", "index.ts")),
    import(join(root, "src", "extension", "weixin-ilink-client.ts")),
    import(join(root, "src", "extension", "weixin-token-lease.ts")),
    import(join(root, "src", "extension", "weixin-state.ts")),
    import(join(root, "src", "extension", "weixin-manifest.ts")),
    import(join(root, "src", "store", "capabilities.ts")),
  ]);
  const runtime = runtimeModule.bootRuntime() as {
    accounts: { credentialsFor(accountId: string): PicodeResult<{ accessToken: string; baseUrl?: string }> };
    guard: { checkActivatable(id: string): PicodeResult<unknown>; catalog: { restoreSettings(settings: unknown[]): void } };
  };
  const capabilitySettings = await capabilitiesModule.loadCapabilitySettings() as PicodeResult<unknown[]>;
  if (capabilitySettings.ok && capabilitySettings.value !== undefined) runtime.guard.catalog.restoreSettings(capabilitySettings.value);
  const store = new stateModule.WeixinStateStore() as {
    readOrEmpty(): Promise<PicodeWeixinState>;
    write(state: PicodeWeixinState): Promise<PicodeResult<void>>;
  };
  const client = new clientModule.IlinkClient();
  const lease = new leaseModule.WeixinTokenLease();
  const capabilityId = String(manifestModule.WEIXIN_CAPABILITY_ID);
  let state = await store.readOrEmpty();
  if (state.accountRefId === undefined || state.ilinkAccountId === undefined) throw new Error("Weixin Account Vault reference is not connected");
  const credentials = (): { accountId: string; token: string; baseUrl: string; userId: string } => {
    const value = expectResult(runtime.accounts.credentialsFor(state.accountRefId!), "Picode Account Vault");
    return { accountId: state.ilinkAccountId!, token: value.accessToken, baseUrl: value.baseUrl ?? "https://ilinkai.weixin.qq.com", userId: state.ilinkUserId ?? "" };
  };
  return createPicodeWeChatRuntime({
    client,
    accountVault: { credentials },
    tokenLease: lease,
    guard: { assertWeChatTransportAllowed() { assertResult(runtime.guard.checkActivatable(capabilityId), "Picode Guard"); } },
    ownerSenderId: config.wechat.ownerSenderId,
    ownerSenderAliases: () => [...new Set([state.ilinkUserId, ...(state.allowedUserIds ?? [])].filter((value): value is string => typeof value === "string" && value !== ""))],
    outboundPeerId: () => {
      if (state.ilinkUserId === undefined || state.ilinkUserId === "") throw new Error("Picode Weixin transport peer is not bound");
      return state.ilinkUserId;
    },
    contextToken: () => state.ilinkUserId === undefined ? undefined : state.contextTokens?.[state.ilinkUserId],
    readSyncBuf: async () => { state = await store.readOrEmpty(); return state.syncBuf; },
    writeSyncBuf: async (syncBuf) => { state = { ...state, syncBuf }; assertResult(await store.write(state), "Picode Weixin state"); },
  });
}
