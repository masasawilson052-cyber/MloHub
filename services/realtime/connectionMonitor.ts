/**
 * Manages Supabase Realtime socket health via realtime.onHeartbeat + foreground/online
 * recovery (Prompt P0-2). Replaces the legacy custom mlohub_health_heartbeat channel.
 */

export type HeartbeatEventStatus = 'sent' | 'ok' | 'error' | 'timeout' | 'disconnected' | string;

export interface RealtimeSocketClientLike {
  realtime?: {
    onHeartbeat?: (cb: (status: HeartbeatEventStatus) => void) => void;
    connect?: () => void;
    isConnected?: () => boolean;
  };
}

export interface TimerProvider {
  setTimeout: (fn: () => void, ms: number) => any;
  clearTimeout: (id: any) => void;
}

export interface ConnectionMonitorCallbacks {
  onStateChanged: () => void;
  onForegroundRecover: () => void;
  onOfflineChanged: (offline: boolean) => void;
}

const BASE_BACKOFF_MS = 1000;
const MAX_BACKOFF_MS = 30_000;

export class RealtimeConnectionMonitor {
  private socketHealthy = false;
  private hadDrop = false;
  private isOffline = false;
  private reconnectAttempts = 0;
  private connectTimer: any = null;
  private cleanupFns: (() => void)[] = [];
  private started = false;

  constructor(
    private readonly client: RealtimeSocketClientLike,
    private readonly timers: TimerProvider,
    private readonly callbacks: ConnectionMonitorCallbacks
  ) {}

  public start(attachGlobalListeners = true) {
    if (this.started) return;
    this.started = true;

    const rt = this.client.realtime;
    if (rt && typeof rt.onHeartbeat === 'function') {
      rt.onHeartbeat((status: HeartbeatEventStatus) => {
        this.handleHeartbeat(status);
      });
    }

    if (attachGlobalListeners) {
      this.attachPlatformListeners();
    }
  }

  public handleHeartbeat(status: HeartbeatEventStatus) {
    if (this.isOffline) return;

    if (status === 'ok') {
      this.clearConnectTimer();
      this.reconnectAttempts = 0;
      this.socketHealthy = true;
      this.callbacks.onStateChanged();
    } else if (status === 'timeout') {
      this.socketHealthy = false;
      this.hadDrop = true;
      this.callbacks.onStateChanged();
    } else if (status === 'disconnected') {
      this.socketHealthy = false;
      this.hadDrop = true;
      this.scheduleConnectWithBackoff();
      this.callbacks.onStateChanged();
    }
  }

  public markSocketAliveFromChannel() {
    if (this.isOffline) return;
    this.clearConnectTimer();
    this.reconnectAttempts = 0;
    if (!this.socketHealthy) {
      this.socketHealthy = true;
    }
  }

  public markDrop() {
    if (this.isOffline) return;
    this.hadDrop = true;
  }

  public consumeDropFlag(): boolean {
    const wasDropped = this.hadDrop;
    this.hadDrop = false;
    return wasDropped;
  }

  public isSocketHealthy(): boolean {
    return this.socketHealthy;
  }

  public hasDropped(): boolean {
    return this.hadDrop;
  }

  public getIsOffline(): boolean {
    return this.isOffline;
  }

  public getReconnectAttempts(): number {
    return this.reconnectAttempts;
  }

  public setOffline(offline: boolean) {
    if (this.isOffline === offline) return;
    this.isOffline = offline;
    if (offline) {
      this.clearConnectTimer();
      this.socketHealthy = false;
      this.hadDrop = true;
      this.callbacks.onStateChanged();
    } else {
      this.reconnectAttempts = 0;
      this.ensureConnected();
      this.callbacks.onStateChanged();
    }
  }

  public ensureConnected() {
    if (this.isOffline) return;
    const rt = this.client.realtime;
    if (!rt || typeof rt.connect !== 'function') return;
    const alreadyConnected = typeof rt.isConnected === 'function' ? rt.isConnected() : false;
    if (!alreadyConnected) {
      try {
        rt.connect();
      } catch {
        // Ignore duplicate connect errors; next heartbeat/backoff retries safely
      }
    }
  }

  public scheduleConnectWithBackoff() {
    if (this.isOffline || this.connectTimer !== null) return;
    const delay = Math.min(BASE_BACKOFF_MS * Math.pow(2, this.reconnectAttempts), MAX_BACKOFF_MS);
    this.reconnectAttempts += 1;
    this.connectTimer = this.timers.setTimeout(() => {
      this.connectTimer = null;
      if (this.isOffline || this.socketHealthy) return;
      this.ensureConnected();
    }, delay);
  }

  public reset() {
    this.clearConnectTimer();
    this.socketHealthy = false;
    this.hadDrop = false;
    this.reconnectAttempts = 0;
  }

  public destroy() {
    this.clearConnectTimer();
    this.cleanupFns.forEach((fn) => {
      try {
        fn();
      } catch {
        // ignore cleanup errors
      }
    });
    this.cleanupFns = [];
    this.started = false;
  }

  private clearConnectTimer() {
    if (this.connectTimer !== null) {
      this.timers.clearTimeout(this.connectTimer);
      this.connectTimer = null;
    }
  }

  private attachPlatformListeners() {
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      const onOnline = () => {
        this.callbacks.onOfflineChanged(false);
        this.callbacks.onForegroundRecover();
      };
      const onOffline = () => {
        this.callbacks.onOfflineChanged(true);
      };
      window.addEventListener('online', onOnline);
      window.addEventListener('offline', onOffline);
      this.cleanupFns.push(() => {
        window.removeEventListener('online', onOnline);
        window.removeEventListener('offline', onOffline);
      });

      if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
        const onVisibility = () => {
          if (document.visibilityState === 'visible') {
            this.callbacks.onForegroundRecover();
          }
        };
        document.addEventListener('visibilitychange', onVisibility);
        this.cleanupFns.push(() => {
          document.removeEventListener('visibilitychange', onVisibility);
        });
      }
    }

    try {
      if (typeof navigator !== 'undefined' && (navigator as any).product === 'ReactNative') {
        // eslint-disable-next-line @typescript-eslint/no-var-requires
        const { AppState } = require('react-native');
        if (AppState && typeof AppState.addEventListener === 'function') {
          const sub = AppState.addEventListener('change', (state: string) => {
            if (state === 'active') {
              this.callbacks.onForegroundRecover();
            }
          });
          if (sub && typeof sub.remove === 'function') {
            this.cleanupFns.push(() => sub.remove());
          }
        }
      }
    } catch {
      // Headless / test environment
    }
  }
}
