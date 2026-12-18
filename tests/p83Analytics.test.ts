import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createTestHarness, SuiteResult } from './harness';
import { CLIENT_ANALYTICS_EVENTS, CLIENT_EVENT_MAP } from '../config/analyticsEvents';
import {
  ANALYTICS_QUEUE_KEY,
  AnalyticsStorage,
  createAnalyticsTracker,
  MAX_EVENT_AGE_MS,
  MAX_QUEUE_SIZE,
  QueuedAnalyticsEvent,
} from '../services/analytics/analyticsQueue';

function createMemoryStorage(): AnalyticsStorage & { dump: () => Record<string, string> } {
  const map = new Map<string, string>();
  return {
    async getItem(k) {
      return map.get(k) ?? null;
    },
    async setItem(k, v) {
      map.set(k, v);
    },
    async removeItem(k) {
      map.delete(k);
    },
    dump() {
      return Object.fromEntries(map.entries());
    },
  };
}

export async function runP83AnalyticsTests(): Promise<SuiteResult> {
  const h = createTestHarness('P8-3 Analytics Queue, Consent & Catalog Parity');

  await h.testAsync('1. Key-parity: config/analyticsEvents.ts matches SQL seed catalog 1:1', async () => {
    const sql1 = fs.readFileSync(
      path.join(process.cwd(), 'supabase/migrations/20261218000001_p8_3_analytics_events_funnels.sql'),
      'utf8'
    );
    const sql2 = fs.readFileSync(
      path.join(process.cwd(), 'supabase/migrations/20261218000002_p8_3_ip_limit_and_order_platform.sql'),
      'utf8'
    );
    const sql3 = fs.readFileSync(
      path.join(process.cwd(), 'supabase/migrations/20261219000003_p8_5b_real_flag_guardrails.sql'),
      'utf8'
    );
    const combinedSql = `${sql1}\n${sql2}\n${sql3}`;

    for (const entry of CLIENT_ANALYTICS_EVENTS) {
      const escapedName = entry.eventName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const hasRow = new RegExp(`\\('${escapedName}',\\s*'CLIENT'`).test(sql1);
      assert.equal(hasRow, true, `SQL seed missing CLIENT event ${entry.eventName}`);
      for (const prop of entry.allowedProps) {
        const hasProp = combinedSql.includes(`'${prop}'`);
        assert.equal(hasProp, true, `SQL seed missing prop ${prop} for ${entry.eventName}`);
      }
    }
    assert.equal(CLIENT_ANALYTICS_EVENTS.length, 16);
    assert.equal('search' in CLIENT_EVENT_MAP, true);
  });

  await h.testAsync('2. Batching flushes automatically at 20 events', async () => {
    const storage = createMemoryStorage();
    const sentBatches: QueuedAnalyticsEvent[][] = [];
    const tracker = createAnalyticsTracker({
      storage,
      sendBatch: async (events) => {
        sentBatches.push(events);
        return true;
      },
    });
    await tracker.ensureHydrated();

    for (let i = 0; i < 20; i += 1) {
      tracker.track('home_view');
    }
    await new Promise((r) => setTimeout(r, 20));

    assert.equal(sentBatches.length, 1);
    assert.equal(sentBatches[0].length, 20);
    assert.equal(tracker.getQueueLength(), 0);
  });

  await h.testAsync('3. 200-event cap & 24h expiry while offline, then flush when back online', async () => {
    const storage = createMemoryStorage();
    let online = false;
    let clock = 1_700_000_000_000;
    const sent: QueuedAnalyticsEvent[] = [];

    // Pre-seed one 25h-old stale event in storage
    const staleEvent: QueuedAnalyticsEvent = {
      event_name: 'home_view',
      occurred_at: new Date(clock - MAX_EVENT_AGE_MS - 60_000).toISOString(),
      session_id: '00000000-0000-4000-8000-000000000001',
      device_hash: 'dev_1',
      app_variant: 'customer',
      app_version: '1.0.0',
      platform: 'web',
      lang: 'en',
      props: {},
    };
    await storage.setItem(ANALYTICS_QUEUE_KEY, JSON.stringify([staleEvent]));

    const tracker = createAnalyticsTracker({
      storage,
      now: () => clock,
      sendBatch: async (events) => {
        if (!online) return false;
        sent.push(...events);
        return true;
      },
    });
    await tracker.ensureHydrated();
    // Stale event dropped on hydration
    assert.equal(tracker.getQueueLength(), 0);

    // Queue 215 events while offline -> capped at 200
    for (let i = 0; i < 215; i += 1) {
      tracker.track('app_open');
    }
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(tracker.getQueueLength(), MAX_QUEUE_SIZE);
    assert.equal(sent.length, 0);

    // Come back online and flush
    online = true;
    const flushedCount = await tracker.flush();
    assert.equal(flushedCount, MAX_QUEUE_SIZE);
    assert.equal(sent.length, MAX_QUEUE_SIZE);
    assert.equal(tracker.getQueueLength(), 0);
  });

  await h.testAsync('4. Consent OFF sends nothing and clears queue', async () => {
    const storage = createMemoryStorage();
    const sent: QueuedAnalyticsEvent[] = [];
    const tracker = createAnalyticsTracker({
      storage,
      sendBatch: async (events) => {
        sent.push(...events);
        return true;
      },
    });
    await tracker.ensureHydrated();
    tracker.track('home_view');
    assert.equal(tracker.getQueueLength(), 1);

    await tracker.setConsent(false);
    assert.equal(tracker.getQueueLength(), 0);

    tracker.track('home_view');
    tracker.track('search', { query: 'pilau', result_count: 2 });
    const flushed = await tracker.flush();
    assert.equal(flushed, 0);
    assert.equal(sent.length, 0);
    assert.equal(await tracker.getConsent(), false);
  });

  return h.summary();
}
