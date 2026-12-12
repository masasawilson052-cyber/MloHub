export type PortalRealtimeDisplayStatus = 'LIVE' | 'CONNECTING' | 'RECONNECTING' | 'OFFLINE';

export interface PollingTimerApi {
  setTimeout: (fn: () => void, ms: number) => any;
  clearTimeout: (id: any) => void;
  setInterval: (fn: () => void, ms: number) => any;
  clearInterval: (id: any) => void;
}

const DEFAULT_POLL_TIMERS: PollingTimerApi = {
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (id) => clearTimeout(id),
  setInterval: (fn, ms) => setInterval(fn, ms),
  clearInterval: (id) => clearInterval(id),
};

/**
 * Safety-net poller: when realtime status has not been LIVE for `graceMs` (15 s),
 * calls `onPoll()` immediately and then every `intervalMs` (20 s) until LIVE again.
 */
export function createPortalFallbackPoller(params: {
  onPoll: () => void;
  graceMs?: number;
  intervalMs?: number;
  timers?: PollingTimerApi;
}) {
  const graceMs = params.graceMs ?? 15_000;
  const intervalMs = params.intervalMs ?? 20_000;
  const timers = params.timers ?? DEFAULT_POLL_TIMERS;

  let graceTimer: any = null;
  let pollInterval: any = null;

  const stop = () => {
    if (graceTimer !== null) {
      timers.clearTimeout(graceTimer);
      graceTimer = null;
    }
    if (pollInterval !== null) {
      timers.clearInterval(pollInterval);
      pollInterval = null;
    }
  };

  const updateStatus = (status: PortalRealtimeDisplayStatus) => {
    if (status === 'LIVE') {
      stop();
      return;
    }
    if (graceTimer !== null || pollInterval !== null) return;
    graceTimer = timers.setTimeout(() => {
      graceTimer = null;
      params.onPoll();
      pollInterval = timers.setInterval(() => {
        params.onPoll();
      }, intervalMs);
    }, graceMs);
  };

  return { updateStatus, stop };
}
