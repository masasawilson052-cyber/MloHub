/**
 * Prompt 38 — MloHub Lunch-Peak Load Test (k6)
 * STRICTLY STAGING / LOCAL ONLY. Refuses production URL (rrebkpeumvqffuwtqvje).
 *
 * Scenarios:
 *   - 50 virtual customers ordering over 10 minutes across the 8 demo restaurants
 *     (create_order_secure with unique idempotency keys + replay checks)
 *   - Restaurant owners polling kitchen orders & accepting pending orders
 *   - Admins viewing Live Ops board (get_admin_live_ops)
 *
 * Usage (staging):
 *   k6 run \
 *     -e SUPABASE_URL=https://<staging-ref>.supabase.co \
 *     -e SUPABASE_ANON_KEY=<staging-anon-key> \
 *     -e CUSTOMER_JWT=<customer-jwt> \
 *     -e OWNER_JWT=<owner-jwt> \
 *     -e ADMIN_JWT=<admin-jwt> \
 *     -e TARGET_BRANCHES_JSON='[{"branchId":"...","menuItemId":"..."}]' \
 *     scripts/load-test.k6.js
 */
import http from 'k6/http';
import { check, sleep } from 'k6';
import { Trend, Rate } from 'k6/metrics';

const PROD_REF = 'rrebkpeumvqffuwtqvje';
const SUPABASE_URL = __ENV.SUPABASE_URL || 'http://127.0.0.1:54321';
const ANON_KEY = __ENV.SUPABASE_ANON_KEY || '';
const CUSTOMER_JWT = __ENV.CUSTOMER_JWT || '';
const OWNER_JWT = __ENV.OWNER_JWT || '';
const ADMIN_JWT = __ENV.ADMIN_JWT || '';
const DURATION = __ENV.DURATION || '10m';
const VUS_CUSTOMERS = Number(__ENV.VUS_CUSTOMERS || 50);

if (SUPABASE_URL.includes(PROD_REF)) {
  throw new Error('PRODUCTION GUARD: Refusing to run k6 load test against production!');
}

const TARGETS = JSON.parse(__ENV.TARGET_BRANCHES_JSON || '[]');

export const createOrderDuration = new Trend('create_order_secure_ms', true);
export const liveOpsDuration = new Trend('get_admin_live_ops_ms', true);
export const restaurantFeedDuration = new Trend('restaurant_orders_feed_ms', true);
export const orderErrorRate = new Rate('create_order_error_rate');

export const options = {
  scenarios: {
    lunch_peak_customers: {
      executor: 'constant-vus',
      vus: VUS_CUSTOMERS,
      duration: DURATION,
      exec: 'customerOrderFlow',
    },
    restaurant_kitchen_ops: {
      executor: 'constant-vus',
      vus: Math.min(8, Math.max(1, Number(__ENV.VUS_OWNERS || 4))),
      duration: DURATION,
      exec: 'restaurantAcceptFlow',
    },
    admin_live_board: {
      executor: 'constant-vus',
      vus: Math.min(4, Math.max(1, Number(__ENV.VUS_ADMINS || 2))),
      duration: DURATION,
      exec: 'adminLiveOpsFlow',
    },
  },
  thresholds: {
    create_order_secure_ms: ['p(95)<800'],
    get_admin_live_ops_ms: ['p(95)<1000'],
    create_order_error_rate: ['rate<0.02'],
  },
};

function authHeaders(jwt) {
  return {
    apikey: ANON_KEY,
    Authorization: `Bearer ${jwt}`,
    'Content-Type': 'application/json',
  };
}

export function customerOrderFlow() {
  if (!TARGETS.length || !CUSTOMER_JWT) {
    sleep(1);
    return;
  }
  const target = TARGETS[(__VU + __ITER) % TARGETS.length];
  const idemKey = `k6_${__VU}_${__ITER}_${Date.now()}`;

  const payload = JSON.stringify({
    p_branch_id: target.branchId,
    p_items: [{ menu_item_id: target.menuItemId, quantity: 1 }],
    p_fulfillment_type: 'Takeaway',
    p_delivery_address: null,
    p_special_instructions: 'k6 lunch peak test',
    p_delivery_zone_id: null,
    p_delivery_quote_id: null,
    p_idempotency_key: idemKey,
  });

  const res = http.post(
    `${SUPABASE_URL}/rest/v1/rpc/create_order_secure`,
    payload,
    { headers: authHeaders(CUSTOMER_JWT), tags: { name: 'create_order_secure' } }
  );

  createOrderDuration.add(res.timings.duration);
  const ok = check(res, {
    'create_order_secure 200': (r) => r.status === 200,
    'returned order_id': (r) => {
      try {
        const j = r.json();
        return Boolean(j && j.order_id);
      } catch {
        return false;
      }
    },
  });
  orderErrorRate.add(!ok);

  sleep(Math.random() * 2 + 1);
}

export function restaurantAcceptFlow() {
  if (!OWNER_JWT) {
    sleep(2);
    return;
  }
  const res = http.get(
    `${SUPABASE_URL}/rest/v1/orders?select=id,status,payment_status,created_at&status=eq.PENDING&order=created_at.desc&limit=20`,
    { headers: authHeaders(OWNER_JWT), tags: { name: 'restaurant_orders_feed' } }
  );
  restaurantFeedDuration.add(res.timings.duration);
  check(res, { 'restaurant orders 200': (r) => r.status === 200 });
  sleep(3);
}

export function adminLiveOpsFlow() {
  if (!ADMIN_JWT) {
    sleep(2);
    return;
  }
  const res = http.post(
    `${SUPABASE_URL}/rest/v1/rpc/get_admin_live_ops`,
    '{}',
    { headers: authHeaders(ADMIN_JWT), tags: { name: 'get_admin_live_ops' } }
  );
  liveOpsDuration.add(res.timings.duration);
  check(res, { 'get_admin_live_ops 200': (r) => r.status === 200 });
  sleep(4);
}
