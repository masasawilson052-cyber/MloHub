export type ResolvedScreenPhase = 'loading' | 'error' | 'empty' | 'ready';

/**
 * Pure state resolver: a failed request MUST NEVER fall through to 'empty'.
 */
export function resolveScreenState(params: {
  isLoading?: boolean;
  error?: string | Error | null;
  isEmpty?: boolean;
  hasData?: boolean;
}): ResolvedScreenPhase {
  const hasError = Boolean(params.error);
  const hasData = params.hasData ?? !params.isEmpty;

  if (params.isLoading && !hasData) {
    return 'loading';
  }
  if (hasError && !hasData) {
    return 'error';
  }
  if (params.isEmpty || !hasData) {
    return 'empty';
  }
  return 'ready';
}

export function isLikelyOfflineError(error: string | Error | null | undefined): boolean {
  if (!error) return false;
  const msg = (typeof error === 'string' ? error : error.message || '').toLowerCase();
  return (
    msg.includes('network') ||
    msg.includes('fetch') ||
    msg.includes('offline') ||
    msg.includes('internet') ||
    msg.includes('timeout') ||
    msg.includes('connection')
  );
}
