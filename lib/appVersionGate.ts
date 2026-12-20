export type VersionGateStatus = 'OK' | 'SOFT' | 'BLOCK';

export interface VersionPolicyResult {
  status: VersionGateStatus;
  variant?: string;
  platform?: string;
  min_supported_version?: string | null;
  latest_version?: string | null;
  store_url?: string | null;
  message_en?: string | null;
  message_sw?: string | null;
}

export interface GateStorage {
  getItem: (_key: string) => Promise<string | null>;
  setItem: (_key: string, _val: string) => Promise<void>;
}

export const VERSION_GATE_CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;
export const SOFT_BANNER_INTERVAL_MS = 24 * 60 * 60 * 1000;
export const GATE_LAST_CHECK_KEY = '@mlohub_version_gate_last_check_ms';
export const GATE_SOFT_DISMISS_KEY = '@mlohub_version_gate_soft_dismiss_ms';
export const GATE_CACHED_POLICY_KEY = '@mlohub_version_gate_cached_policy';

export function shouldCheckVersionGate(lastCheckMs: number | null, nowMs: number): boolean {
  if (lastCheckMs == null || !Number.isFinite(lastCheckMs)) return true;
  return nowMs - lastCheckMs >= VERSION_GATE_CHECK_INTERVAL_MS;
}

export function shouldShowSoftBanner(lastDismissMs: number | null, nowMs: number): boolean {
  if (lastDismissMs == null || !Number.isFinite(lastDismissMs)) return true;
  return nowMs - lastDismissMs >= SOFT_BANNER_INTERVAL_MS;
}

export interface EvaluateGateDeps {
  variant: string;
  platform: string;
  currentVersion: string;
  nowMs?: number;
  storage: GateStorage;
  fetchPolicy: (_variant: string, _platform: string, _version: string) => Promise<VersionPolicyResult | null>;
}

export interface EvaluatedGateState {
  status: VersionGateStatus;
  showBanner: boolean;
  offlineFallback: boolean;
  policy: VersionPolicyResult | null;
}

export async function evaluateVersionGate(deps: EvaluateGateDeps): Promise<EvaluatedGateState> {
  if (deps.platform === 'web') {
    return { status: 'OK', showBanner: false, offlineFallback: false, policy: null };
  }

  const nowMs = deps.nowMs ?? Date.now();
  const lastCheckRaw = await deps.storage.getItem(GATE_LAST_CHECK_KEY).catch(() => null);
  const lastCheckMs = lastCheckRaw ? Number(lastCheckRaw) : null;

  let policy: VersionPolicyResult | null = null;
  let offlineFallback = false;

  if (shouldCheckVersionGate(lastCheckMs, nowMs)) {
    try {
      policy = await deps.fetchPolicy(deps.variant, deps.platform, deps.currentVersion);
      await deps.storage.setItem(GATE_LAST_CHECK_KEY, String(nowMs)).catch(() => {});
      if (policy) {
        await deps.storage.setItem(GATE_CACHED_POLICY_KEY, JSON.stringify(policy)).catch(() => {});
      }
    } catch {
      // Offline or network failure must NEVER block the user
      offlineFallback = true;
      return { status: 'OK', showBanner: false, offlineFallback: true, policy: null };
    }
  } else {
    const cachedRaw = await deps.storage.getItem(GATE_CACHED_POLICY_KEY).catch(() => null);
    if (cachedRaw) {
      try {
        policy = JSON.parse(cachedRaw) as VersionPolicyResult;
      } catch {
        policy = null;
      }
    }
  }

  if (!policy || policy.status === 'OK') {
    return { status: 'OK', showBanner: false, offlineFallback, policy };
  }

  if (policy.status === 'BLOCK') {
    return { status: 'BLOCK', showBanner: false, offlineFallback, policy };
  }

  const lastDismissRaw = await deps.storage.getItem(GATE_SOFT_DISMISS_KEY).catch(() => null);
  const lastDismissMs = lastDismissRaw ? Number(lastDismissRaw) : null;
  const showBanner = shouldShowSoftBanner(lastDismissMs, nowMs);

  return { status: 'SOFT', showBanner, offlineFallback, policy };
}

export async function dismissSoftUpdateBanner(storage: GateStorage, nowMs = Date.now()): Promise<void> {
  await storage.setItem(GATE_SOFT_DISMISS_KEY, String(nowMs)).catch(() => {});
}
