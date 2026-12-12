/**
 * Manages Supabase Realtime postgres_changes data channels (Prompt P0-2).
 *
 * Key invariants:
 * - Never unsubscribes on transient CHANNEL_ERROR / TIMED_OUT (the client auto-rejoins).
 * - If still not SUBSCRIBED after 30 s, removes via removeChannel() and recreates with a
 *   new generation suffix (`_g<N>`).
 * - Ignores status callbacks from stale generations and deliberately closed channels so an
 *   intentional close NEVER triggers a reconnect.
 * - Uses supabase.removeChannel() everywhere instead of channel.unsubscribe().
 */
import { TimerProvider } from './connectionMonitor';

export interface TableSubscriptionConfig {
  table: string;
  filter?: string;
  schema?: string;
}

export interface RealtimeChannelLike {
  on: (event: string, filter: any, cb: (payload: any) => void) => RealtimeChannelLike;
  subscribe: (cb?: (status: string, err?: any) => void) => RealtimeChannelLike;
  unsubscribe?: () => any;
}

export interface RealtimeChannelClientLike {
  channel: (name: string) => RealtimeChannelLike;
  removeChannel: (channel: RealtimeChannelLike) => any;
}

type ChannelHealthState = 'JOINING' | 'SUBSCRIBED' | 'DEGRADED';

interface ManagedChannelEntry {
  topic: string;
  config: TableSubscriptionConfig;
  channel: RealtimeChannelLike;
  generation: number;
  state: ChannelHealthState;
  closedByUs: boolean;
  recoveryTimer: any;
}

export interface ChannelManagerCallbacks {
  onPostgresChange: (topic: string, payload: any) => void;
  onChannelSubscribed: (topic: string) => void;
  onChannelDegraded: (topic: string, reason: string) => void;
}

const CHANNEL_RECOVERY_TIMEOUT_MS = 30_000;

export class RealtimeChannelManager {
  private entries = new Map<string, ManagedChannelEntry>();
  private generationCounter = 0;

  constructor(
    private readonly client: RealtimeChannelClientLike,
    private readonly timers: TimerProvider,
    private readonly callbacks: ChannelManagerCallbacks
  ) {}

  public hasChannel(topic: string): boolean {
    return this.entries.has(topic);
  }

  public getActiveCount(): number {
    return this.entries.size;
  }

  public allSubscribed(): boolean {
    for (const entry of this.entries.values()) {
      if (entry.state !== 'SUBSCRIBED') return false;
    }
    return true;
  }

  public hasDegradedChannel(): boolean {
    for (const entry of this.entries.values()) {
      if (entry.state === 'DEGRADED') return true;
    }
    return false;
  }

  public ensureChannel(topic: string, config: TableSubscriptionConfig) {
    if (this.entries.has(topic)) return;
    this.openChannel(topic, config);
  }

  public removeChannelForTopic(topic: string) {
    const entry = this.entries.get(topic);
    if (!entry) return;
    this.entries.delete(topic);
    this.teardownEntry(entry);
  }

  public removeByPrefix(prefix: string): string[] {
    const removed: string[] = [];
    for (const topic of Array.from(this.entries.keys())) {
      if (topic.startsWith(prefix)) {
        this.removeChannelForTopic(topic);
        removed.push(topic);
      }
    }
    return removed;
  }

  public removeAll() {
    for (const entry of Array.from(this.entries.values())) {
      this.teardownEntry(entry);
    }
    this.entries.clear();
  }

  public recreateAll(topicConfigs: Map<string, TableSubscriptionConfig>) {
    this.removeAll();
    for (const [topic, config] of topicConfigs.entries()) {
      this.openChannel(topic, config);
    }
  }

  private openChannel(topic: string, config: TableSubscriptionConfig) {
    const gen = ++this.generationCounter;
    const safeTopic = topic.replace(/[^a-zA-Z0-9_-]/g, '_');
    const channelName = `sb_rt_${safeTopic}_g${gen}`;

    const channel = this.client.channel(channelName);
    const entry: ManagedChannelEntry = {
      topic,
      config,
      channel,
      generation: gen,
      state: 'JOINING',
      closedByUs: false,
      recoveryTimer: null,
    };
    this.entries.set(topic, entry);

    const params: Record<string, any> = {
      event: '*',
      schema: config.schema || 'public',
      table: config.table,
    };
    if (config.filter) {
      params.filter = config.filter;
    }

    try {
      channel
        .on('postgres_changes', params, (payload: any) => {
          const current = this.entries.get(topic);
          if (!current || current.generation !== gen || current.closedByUs) return;
          this.callbacks.onPostgresChange(topic, payload);
        })
        .subscribe((status: string) => {
          this.handleChannelStatus(topic, gen, status);
        });
    } catch (err: any) {
      this.handleChannelStatus(topic, gen, 'CHANNEL_ERROR', err?.message);
    }
  }

  private handleChannelStatus(topic: string, gen: number, status: string, detail?: string) {
    const entry = this.entries.get(topic);
    // Ignore callbacks from stale generations or channels closed on purpose
    if (!entry || entry.generation !== gen || entry.closedByUs) {
      return;
    }

    if (status === 'SUBSCRIBED') {
      this.clearRecoveryTimer(entry);
      entry.state = 'SUBSCRIBED';
      this.callbacks.onChannelSubscribed(topic);
    } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
      // Do NOT unsubscribe on transient error/timeout; let Supabase Realtime rejoin.
      // Mark degraded and schedule a 30s fallback recreation with a fresh generation suffix.
      entry.state = 'DEGRADED';
      this.scheduleRecovery(entry);
      this.callbacks.onChannelDegraded(topic, detail || status);
    }
  }

  private scheduleRecovery(entry: ManagedChannelEntry) {
    if (entry.recoveryTimer !== null || entry.closedByUs) return;
    const targetGen = entry.generation;
    const topic = entry.topic;
    entry.recoveryTimer = this.timers.setTimeout(() => {
      const current = this.entries.get(topic);
      if (!current || current.generation !== targetGen || current.closedByUs) return;
      current.recoveryTimer = null;
      if (current.state === 'SUBSCRIBED') return;

      const config = current.config;
      this.entries.delete(topic);
      this.teardownEntry(current);
      this.openChannel(topic, config);
    }, CHANNEL_RECOVERY_TIMEOUT_MS);
  }

  private teardownEntry(entry: ManagedChannelEntry) {
    entry.closedByUs = true;
    this.clearRecoveryTimer(entry);
    try {
      this.client.removeChannel(entry.channel);
    } catch {
      // Ignore teardown errors during shutdown
    }
  }

  private clearRecoveryTimer(entry: ManagedChannelEntry) {
    if (entry.recoveryTimer !== null) {
      this.timers.clearTimeout(entry.recoveryTimer);
      entry.recoveryTimer = null;
    }
  }
}
