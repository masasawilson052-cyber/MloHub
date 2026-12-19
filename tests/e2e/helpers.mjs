import crypto from 'node:crypto';
import path from 'node:path';

export const BASE_URL = (process.env.E2E_BASE_URL || 'http://127.0.0.1:4173').replace(/\/+$/, '');
export const SUPABASE_URL = (process.env.EXPO_PUBLIC_SUPABASE_URL || 'http://127.0.0.1:54321').replace(/\/+$/, '');
export const ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || '';
export const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
export const JWT_SECRET = process.env.SUPABASE_JWT_SECRET || 'super-secret-jwt-token-with-at-least-32-characters-long';
export const TRACE_DIR = path.resolve(process.cwd(), 'test-results');

export const IDS = {
  cust1: '11111111-e2e0-e2e0-8500-000000000001',
  cust2: '11111111-e2e0-e2e0-8500-000000000002',
  owner: '11111111-e2e0-e2e0-8500-000000000003',
  fin: '11111111-e2e0-e2e0-8500-000000000004',
  admin2: '11111111-e2e0-e2e0-8500-000000000005',
  rest: 'rest_e2e_main',
  branch: '22222222-e2e0-e2e0-8500-000000000001',
  item1: 'item_e2e_1',
  item2: 'item_e2e_2',
  modOption: '11111111-e2e2-e2e2-8500-000000000001',
  payoutDest: '44444444-e2e0-e2e0-8500-000000000001',
  settlement: '44444444-e2e1-e2e1-8500-000000000001',
  deliveryQuote: '55555555-e2e0-e2e0-8500-000000000001',
};

export function mintAal2Token(userId, email) {
  const b64u = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const header = b64u({ alg: 'HS256', typ: 'JWT' });
  const payload = b64u({
    aud: 'authenticated',
    exp: now + 3600,
    iat: now,
    sub: userId,
    email,
    role: 'authenticated',
    aal: 'aal2',
  });
  const sig = crypto.createHmac('sha256', JWT_SECRET).update(`${header}.${payload}`).digest('base64url');
  return `${header}.${payload}.${sig}`;
}

export async function signInToken(email, password = 'E2ePass!2026') {
  const res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: ANON_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  if (!res.ok) {
    throw new Error(`Auth signIn failed for ${email}: HTTP ${res.status} ${await res.text()}`);
  }
  return res.json();
}

export async function rpcCall(fnName, body = {}, token = SERVICE_KEY) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fnName}`, {
    method: 'POST',
    headers: {
      apikey: token === SERVICE_KEY ? SERVICE_KEY : ANON_KEY,
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = text; }
  return { ok: res.ok, status: res.status, data: json, raw: text };
}

export async function restSelect(tableAndQuery, token = SERVICE_KEY) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${tableAndQuery}`, {
    headers: {
      apikey: token === SERVICE_KEY ? SERVICE_KEY : ANON_KEY,
      Authorization: `Bearer ${token}`,
    },
  });
  if (!res.ok) throw new Error(`REST select ${tableAndQuery} failed: ${res.status} ${await res.text()}`);
  return res.json();
}

export async function restPatch(tableAndQuery, body) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${tableAndQuery}`, {
    method: 'PATCH',
    headers: {
      apikey: SERVICE_KEY,
      Authorization: `Bearer ${SERVICE_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`REST patch ${tableAndQuery} failed: ${res.status} ${await res.text()}`);
}

export async function captureSandboxPayment(orderId, userId, amountTzs) {
  const payId = `pay_e2e_${Date.now()}_${Math.floor(Math.random() * 10000)}`;
  const merchRef = `REF-${payId}`;
  const ins = await fetch(`${SUPABASE_URL}/rest/v1/payments`, {
    method: 'POST',
    headers: {
      apikey: SERVICE_KEY,
      Authorization: `Bearer ${SERVICE_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      id: payId,
      order_id: orderId,
      user_id: userId,
      restaurant_id: IDS.rest,
      amount_tzs: amountTzs,
      platform_commission_tzs: 0,
      net_restaurant_payout_tzs: 0,
      payment_method: 'M_PESA',
      method_code: 'MPESA',
      payment_type: 'ORDER_FULL',
      phone_number: '+255712900001',
      merchant_reference: merchRef,
      provider: 'SANDBOX',
      status: 'PENDING',
    }),
  });
  if (!ins.ok) throw new Error(`Insert payment failed: ${ins.status} ${await ins.text()}`);
  const hook = await rpcCall('confirm_payment_webhook_rpc', {
    p_merchant_reference: merchRef,
    p_gateway_reference: `GW-${payId}`,
    // The webhook only accepts clickpesa/selcom/sandbox and must match payments.provider (same as staging).
    p_provider: 'sandbox',
    p_collected_amount: amountTzs,
    p_event_id: `evt_${payId}`,
    p_raw_payload: { sandbox: true },
  });
  if (!hook.ok) throw new Error(`confirm_payment_webhook_rpc failed: ${hook.raw}`);
  return hook;
}

/** A new delivery quote per attempt: create_order_secure consumes a quote, so a retry cannot reuse it. */
export async function freshDeliveryQuote(userId) {
  const id = crypto.randomUUID();
  const res = await fetch(`${SUPABASE_URL}/rest/v1/delivery_quotes`, {
    method: 'POST',
    headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      id, user_id: userId, branch_id: IDS.branch,
      pickup_latitude: -6.779, pickup_longitude: 39.225, destination_latitude: -6.779, destination_longitude: 39.225,
      distance_meters: 1000, duration_seconds: 600, delivery_fee_tzs: 2000,
      expires_at: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
    }),
  });
  if (!res.ok) throw new Error(`Insert delivery quote failed: ${res.status} ${await res.text()}`);
  return id;
}

export async function runWithTraceRetry(browser, name, fn) {
  let lastErr;
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    await context.tracing.start({ screenshots: true, snapshots: true });
    try {
      await fn(context, attempt);
      await context.tracing.stop();
      console.log(`PASS [attempt ${attempt}]: ${name}`);
      return;
    } catch (err) {
      lastErr = err;
      const slug = name.replace(/[^a-z0-9]+/gi, '_').toLowerCase();
      await context.tracing.stop({ path: path.join(TRACE_DIR, `${slug}-attempt-${attempt}.zip`) });
      console.warn(`RETRY [${attempt}/2] ${name}: ${err?.message || err}`);
    } finally {
      await context.close();
    }
  }
  throw lastErr;
}
