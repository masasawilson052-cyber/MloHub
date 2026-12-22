export type ConnectionStatus = 'online' | 'slow' | 'offline';

export interface ConnectionSignals {
  isConnected?: boolean | null;
  isInternetReachable?: boolean | null;
  cellularGeneration?: string | null;
  webEffectiveType?: string | null;
  recentLatenciesMs?: number[];
}

export function classifyConnection(signals: ConnectionSignals): ConnectionStatus {
  if (signals.isConnected === false || signals.isInternetReachable === false) {
    return 'offline';
  }
  const gen = String(signals.cellularGeneration || '').toLowerCase();
  if (gen === '2g') {
    return 'slow';
  }
  const eff = String(signals.webEffectiveType || '').toLowerCase();
  if (eff === '2g' || eff === 'slow-2g') {
    return 'slow';
  }
  const latencies = signals.recentLatenciesMs || [];
  if (latencies.length >= 3) {
    const last3 = latencies.slice(-3);
    const avg = last3.reduce((acc, v) => acc + v, 0) / last3.length;
    if (avg > 4000) {
      return 'slow';
    }
  }
  return 'online';
}

const recentLatencies: number[] = [];

export function recordApiLatency(ms: number): void {
  if (!Number.isFinite(ms) || ms < 0) return;
  recentLatencies.push(ms);
  if (recentLatencies.length > 10) {
    recentLatencies.shift();
  }
}

export function getRecentApiLatencies(): number[] {
  return recentLatencies.slice();
}

export function resetApiLatenciesForTests(): void {
  recentLatencies.length = 0;
}

export function mapFriendlyErrorCode(
  err: unknown,
  t: (_key: string, _vars?: Record<string, string | number>) => string
): string {
  const msg = String((err as any)?.message || err || '');
  if (msg.includes('429') || msg.includes('RATE_LIMIT')) {
    return t('rateLimitError');
  }
  return t('oopsBody');
}
