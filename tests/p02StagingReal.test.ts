/**
 * Prompt P0-2 Unit Test Suite:
 *  1. CORS (corsHeadersFor): allowed origin, unknown origin, wildcard rejected, no Origin, localhost refused in production
 *  2. RealtimeService with fake realtime client & fake timers:
 *     - deliberately closed channel causes 0 reconnects in 60s
 *     - CHANNEL_ERROR -> RECONNECTING, then SUBSCRIBED -> LIVE with exactly 1 resync
 *     - heartbeat 'disconnected' calls connect() with bounded exponential backoff
 *     - cleanup uses removeChannel (never channel.unsubscribe)
 *     - portal fallback poller starts after 15s not live, polls every 20s, stops when live, and new-order chime filter detects polled paid PENDING orders
 *  3. Build stamp (lib/buildInfo.ts): EAT formatting, banner format, fallback 'dev'
 */
import { corsHeadersFor, parseAllowedOriginsEnv } from '../supabase/functions/_shared/cors';
import { RealtimeServiceImpl } from '../services/RealtimeService';
import { createPortalFallbackPoller } from '../services/realtime/portalFallbackPoller';
import { filterBranchPaidPendingOrders } from '../services/orderAlertFilter';
import {
  formatBuildStampLine,
  formatBuildTimeEat,
  formatEnvironmentBannerText,
  getBuildInfo,
} from '../lib/buildInfo';
import { Order } from '../types/domain';

interface ScheduledTimer {
  id: number;
  fn: () => void;
  runAt: number;
  intervalMs?: number;
  cleared: boolean;
}

class FakeTimerClock {
  public now = 0;
  private nextId = 1;
  private timers: ScheduledTimer[] = [];

  public api = {
    setTimeout: (fn: () => void, ms: number) => {
      const id = this.nextId++;
      this.timers.push({ id, fn, runAt: this.now + ms, cleared: false });
      return id;
    },
    clearTimeout: (id: any) => {
      const t = this.timers.find((x) => x.id === id);
      if (t) t.cleared = true;
    },
    setInterval: (fn: () => void, ms: number) => {
      const id = this.nextId++;
      this.timers.push({ id, fn, runAt: this.now + ms, intervalMs: ms, cleared: false });
      return id;
    },
    clearInterval: (id: any) => {
      const t = this.timers.find((x) => x.id === id);
      if (t) t.cleared = true;
    },
  };

  public advanceBy(ms: number) {
    const target = this.now + ms;
    while (true) {
      const due = this.timers
        .filter((t) => !t.cleared && t.runAt <= target)
        .sort((a, b) => a.runAt - b.runAt);
      if (due.length === 0) break;
      const next = due[0];
      this.now = next.runAt;
      if (next.intervalMs != null) {
        next.runAt = this.now + next.intervalMs;
      } else {
        next.cleared = true;
      }
      next.fn();
    }
    this.now = target;
  }
}

function createFakeSupabaseRealtimeClient() {
  let heartbeatCb: ((status: string) => void) | null = null;
  let connected = false;
  const connectCallTimes: number[] = [];
  const createdChannels: {
    name: string;
    statusCb?: (status: string) => void;
    unsubscribeCalled: number;
    removed: boolean;
  }[] = [];
  const removedChannels: string[] = [];

  const client = {
    realtime: {
      onHeartbeat: (cb: (status: string) => void) => {
        heartbeatCb = cb;
      },
      connect: () => {
        connectCallTimes.push(Date.now());
      },
      isConnected: () => connected,
    },
    channel: (name: string) => {
      const rec = { name, statusCb: undefined as ((s: string) => void) | undefined, unsubscribeCalled: 0, removed: false };
      createdChannels.push(rec);
      const ch = {
        __name: name,
        on: (_evt: string, _filter: any, _cb: any) => ch,
        subscribe: (cb?: (status: string) => void) => {
          rec.statusCb = cb;
          return ch;
        },
        unsubscribe: () => {
          rec.unsubscribeCalled += 1;
          rec.statusCb?.('CLOSED');
        },
      };
      return ch;
    },
    removeChannel: (ch: any) => {
      const rec = createdChannels.find((c) => c.name === ch?.__name);
      if (rec) {
        rec.removed = true;
        removedChannels.push(rec.name);
        // Simulate Supabase Realtime emitting CLOSED when a channel is removed
        rec.statusCb?.('CLOSED');
      }
    },
  };

  return {
    client,
    emitHeartbeat: (s: string) => {
      connected = s === 'ok';
      heartbeatCb?.(s);
    },
    createdChannels,
    removedChannels,
    connectCallTimes,
  };
}

export async function runP02StagingRealTests(): Promise<{ passed: number; failed: number }> {
  let passed = 0;
  let failed = 0;

  const check = (cond: boolean, label: string) => {
    if (cond) {
      console.log(`  ✓ ${label}`);
      passed++;
    } else {
      console.error(`  ✗ FAIL: ${label}`);
      failed++;
    }
  };

  console.log('\n================================================================');
  console.log('🚀 PROMPT P0-2: CORS, REALTIME STABILITY, POLLING & BUILD STAMP');
  console.log('================================================================');

  // --- 1. CORS unit tests ---
  const reqStaging = new Request('https://example.test/send-otp', {
    method: 'OPTIONS',
    headers: { origin: 'https://mlohub--staging.expo.app' },
  });
  const resStaging = corsHeadersFor(reqStaging, {
    allowedOrigins: 'https://mlohub--staging.expo.app, https://*.evil.test, http://insecure.test',
    appEnv: 'staging',
  });
  check(
    resStaging['Access-Control-Allow-Origin'] === 'https://mlohub--staging.expo.app',
    'CORS echoes exact allowed https origin from ALLOWED_ORIGINS'
  );
  check(
    parseAllowedOriginsEnv('https://mlohub--staging.expo.app, https://*.expo.app, http://foo.com').length === 1,
    'CORS parser rejects wildcards and non-https entries'
  );

  const reqUnknown = new Request('https://example.test/send-otp', {
    method: 'OPTIONS',
    headers: { origin: 'https://evil-phisher.example' },
  });
  const resUnknown = corsHeadersFor(reqUnknown, {
    allowedOrigins: 'https://mlohub--staging.expo.app',
    appEnv: 'staging',
  });
  check(
    resUnknown['Access-Control-Allow-Origin'] === 'https://mlohub.co.tz',
    'CORS fails closed for unknown web origins'
  );

  const reqNative = new Request('https://example.test/send-otp', { method: 'POST' });
  const resNative = corsHeadersFor(reqNative, { appEnv: 'production' });
  check(resNative['Access-Control-Allow-Origin'] === '*', 'CORS allows native requests without Origin header');

  const reqLocal = new Request('https://example.test/send-otp', {
    method: 'OPTIONS',
    headers: { origin: 'http://localhost:8081' },
  });
  const resLocalStaging = corsHeadersFor(reqLocal, { appEnv: 'staging' });
  const resLocalProd = corsHeadersFor(reqLocal, { appEnv: 'production' });
  check(
    resLocalStaging['Access-Control-Allow-Origin'] === 'http://localhost:8081',
    'CORS permits localhost when APP_ENV is not production'
  );
  check(
    resLocalProd['Access-Control-Allow-Origin'] === 'https://mlohub.co.tz',
    'CORS refuses localhost when APP_ENV is production'
  );

  // --- 2. RealtimeService fake-client + fake-timer tests ---
  {
    const clock = new FakeTimerClock();
    const fake = createFakeSupabaseRealtimeClient();
    const rt = new RealtimeServiceImpl({
      client: fake.client,
      isConfigured: () => true,
      timers: clock.api,
      attachGlobalListeners: false,
    });

    check(rt.getStatus().state === 'CONNECTING', 'Realtime starts in CONNECTING (not RECONNECTING)');

    const unsub = rt.subscribeToRestaurantOrders('rest_1', () => {});
    check(fake.createdChannels.length === 1, 'Opens one data channel without custom heartbeat channel');
    fake.createdChannels[0].statusCb?.('SUBSCRIBED');
    check(rt.getStatus().state === 'LIVE', 'Reaches LIVE once data channel is SUBSCRIBED');

    // Deliberately close channel -> 0 reconnects in 60s and uses removeChannel (never unsubscribe)
    const channelsBeforeClose = fake.createdChannels.length;
    unsub();
    clock.advanceBy(60_000);
    check(
      fake.createdChannels.length === channelsBeforeClose,
      'Deliberately closed channel causes 0 reconnects in 60 s'
    );
    check(fake.removedChannels.length === 1, 'Cleanup calls supabase.removeChannel');
    check(fake.createdChannels[0].unsubscribeCalled === 0, 'Cleanup never calls channel.unsubscribe()');
  }

  {
    const clock = new FakeTimerClock();
    const fake = createFakeSupabaseRealtimeClient();
    const rt = new RealtimeServiceImpl({
      client: fake.client,
      isConfigured: () => true,
      timers: clock.api,
      attachGlobalListeners: false,
    });

    let resyncCount = 0;
    rt.registerResyncCallback('portal', () => {
      resyncCount += 1;
    });

    rt.subscribeToRestaurantOrders('rest_2', () => {});
    fake.createdChannels[0].statusCb?.('SUBSCRIBED');
    check(resyncCount === 0, 'Initial LIVE does not spuriously fire drop-resync');

    // Channel error -> RECONNECTING (without unsubscribing), then SUBSCRIBED -> LIVE with exactly 1 resync
    fake.createdChannels[0].statusCb?.('CHANNEL_ERROR');
    check(rt.getStatus().state === 'RECONNECTING', 'CHANNEL_ERROR transitions status to RECONNECTING');
    check(fake.removedChannels.length === 0, 'CHANNEL_ERROR does NOT immediately unsubscribe/remove channel');

    fake.createdChannels[0].statusCb?.('SUBSCRIBED');
    check(rt.getStatus().state === 'LIVE', 'SUBSCRIBED returns status to LIVE');
    check(resyncCount === 1, 'Returning to LIVE after drop executes resync exactly once');

    // Heartbeat 'disconnected' calls connect() with bounded exponential backoff
    fake.emitHeartbeat('disconnected');
    check(rt.getStatus().state === 'RECONNECTING', 'Heartbeat disconnected sets RECONNECTING');
    clock.advanceBy(1000);
    check(fake.connectCallTimes.length === 1, 'Heartbeat disconnected calls connect() after 1s backoff');
    fake.emitHeartbeat('disconnected');
    clock.advanceBy(1999);
    check(fake.connectCallTimes.length === 1, 'Second backoff waits 2s before next connect()');
    clock.advanceBy(1);
    check(fake.connectCallTimes.length === 2, 'Second connect() fires at 2s bounded backoff');

    // Sign-out removes all channels via removeChannel
    rt.bindAuthSession('usr_1', 'rest_2');
    rt.bindAuthSession(null, null);
    check(fake.removedChannels.length >= 1, 'Sign-out removes active channels via removeChannel');
  }

  // --- 3. Portal fallback polling & new-order chime compatibility ---
  {
    const clock = new FakeTimerClock();
    let pollCalls = 0;
    const polledOrders: Order[] = [];
    const poller = createPortalFallbackPoller({
      onPoll: () => {
        pollCalls += 1;
        if (pollCalls === 1) {
          polledOrders.push({
            id: 'ord_polled_1',
            orderNumber: 'MLO-POLL-1',
            customerId: 'cust_1',
            restaurantId: 'rest_1',
            branchId: 'branch_1',
            status: 'PENDING',
            paymentStatus: 'SUCCESS',
            subtotalTzs: 10000,
            serviceFeeTzs: 300,
            deliveryFeeTzs: 2000,
            totalTzs: 12300,
            currency: 'TZS',
            fulfillmentType: 'Delivery',
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          });
        }
      },
      graceMs: 15_000,
      intervalMs: 20_000,
      timers: clock.api,
    });

    poller.updateStatus('RECONNECTING');
    clock.advanceBy(14_999);
    check(pollCalls === 0, 'Polling does NOT start before 15 s not-live grace window');
    clock.advanceBy(1);
    check(pollCalls === 1, 'Polling fires at 15 s when still not LIVE');
    check(
      filterBranchPaidPendingOrders(polledOrders, 'branch_1').length === 1,
      'Polled paid PENDING order is detected by useNewOrderAlert filter so chime still rings'
    );
    clock.advanceBy(20_000);
    check(pollCalls === 2, 'Polling repeats every 20 s while not LIVE');
    poller.updateStatus('LIVE');
    clock.advanceBy(60_000);
    check(pollCalls === 2, 'Polling stops immediately once status returns to LIVE');
  }

  // --- 4. Build stamp formatting & fallback ---
  const fallbackInfo = getBuildInfo({ appEnv: undefined, commit: undefined, buildTimeIso: undefined });
  check(fallbackInfo.commit === 'dev', 'Build info falls back to commit="dev" when unset');
  check(
    formatBuildTimeEat('2026-12-12T11:05:00Z', 'sw') === '12 Des 14:05',
    'formatBuildTimeEat formats UTC timestamp in EAT (UTC+3) Swahili ("12 Des 14:05")'
  );
  check(
    formatBuildTimeEat('2026-12-12T11:05:00Z', 'en') === '12 Dec 14:05',
    'formatBuildTimeEat formats UTC timestamp in EAT (UTC+3) English ("12 Dec 14:05")'
  );
  const banner = formatEnvironmentBannerText({
    appEnv: 'staging',
    commit: 'abc1234',
    buildTimeIso: '2026-12-12T11:05:00Z',
  });
  check(
    banner === 'MAJARIBIO • STAGING • abc1234 • 12 Des 14:05',
    'Environment banner matches "MAJARIBIO • STAGING • abc1234 • 12 Des 14:05"'
  );
  check(
    formatBuildStampLine({ appEnv: 'production', commit: 'abc1234', buildTimeIso: '2026-12-12T11:05:00Z' }, 'en') ===
      'PRODUCTION • abc1234 • 12 Dec 14:05 EAT',
    'formatBuildStampLine formats production stamp cleanly'
  );

  console.log(`\n✓ P0-2 suite finished: ${passed} passed, ${failed} failed.`);
  return { passed, failed };
}
