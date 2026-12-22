import { assertEquals } from 'jsr:@std/assert';
import { PROMPT_WINDOW_SECONDS, resolveSupersedePendingPayment, type PendingPaymentRow } from './supersede.ts';

function makePending(ageSeconds: number, methodCode = 'MPESA'): PendingPaymentRow {
  const createdAt = new Date(1_700_000_000_000 - ageSeconds * 1000).toISOString();
  return {
    id: 'pay_1',
    order_id: 'ord_1',
    status: 'PENDING',
    method_code: methodCode,
    provider: 'selcom',
    provider_reference: 'prov_1',
    merchant_reference: 'MH_1',
    amount_tzs: 21000,
    created_at: createdAt,
  };
}

Deno.test('supersede_pending before 120s with same provider returns 409 PROMPT_STILL_ACTIVE', async () => {
  const res = await resolveSupersedePendingPayment({
    activeOrderPayment: makePending(45, 'MPESA'),
    requestedMethodCode: 'MPESA',
    nowMs: 1_700_000_000_000,
    queryGatewayStatus: async () => {
      throw new Error('should not query gateway');
    },
    confirmPaidPayment: async () => ({ ok: true }),
    expirePendingPayment: async () => {},
  });
  assertEquals(res.action, 'RESPOND');
  assertEquals(res.statusCode, 409);
  assertEquals(res.body?.error, 'PROMPT_STILL_ACTIVE');
  assertEquals(res.body?.retryAfterSeconds, PROMPT_WINDOW_SECONDS - 45);
});

Deno.test('supersede_pending with different provider queries gateway and confirms if PAID', async () => {
  let confirmedId = '';
  const res = await resolveSupersedePendingPayment({
    activeOrderPayment: makePending(20, 'MPESA'),
    requestedMethodCode: 'AIRTEL_MONEY',
    nowMs: 1_700_000_000_000,
    queryGatewayStatus: async () => ({ status: 'PAID', gatewayReference: 'gw_99' }),
    confirmPaidPayment: async (p) => {
      confirmedId = p.id;
      return { ok: true };
    },
    expirePendingPayment: async () => {},
  });
  assertEquals(res.action, 'RESPOND');
  assertEquals(res.statusCode, 200);
  assertEquals(res.body?.status, 'SUCCESS');
  assertEquals(confirmedId, 'pay_1');
});

Deno.test('supersede_pending after 120s when gateway FAILED expires with SUPERSEDED_BY_CUSTOMER and proceeds', async () => {
  let expiredReason = '';
  const res = await resolveSupersedePendingPayment({
    activeOrderPayment: makePending(130, 'MPESA'),
    requestedMethodCode: 'MPESA',
    nowMs: 1_700_000_000_000,
    queryGatewayStatus: async () => ({ status: 'EXPIRED' }),
    confirmPaidPayment: async () => ({ ok: true }),
    expirePendingPayment: async (_id, reason) => {
      expiredReason = reason;
    },
  });
  assertEquals(res.action, 'PROCEED_NEW');
  assertEquals(expiredReason, 'SUPERSEDED_BY_CUSTOMER');
});

Deno.test('supersede_pending when gateway still PENDING returns 409 PROMPT_STILL_ACTIVE', async () => {
  const res = await resolveSupersedePendingPayment({
    activeOrderPayment: makePending(150, 'MPESA'),
    requestedMethodCode: 'MPESA',
    nowMs: 1_700_000_000_000,
    queryGatewayStatus: async () => ({ status: 'PENDING' }),
    confirmPaidPayment: async () => ({ ok: true }),
    expirePendingPayment: async () => {},
  });
  assertEquals(res.action, 'RESPOND');
  assertEquals(res.statusCode, 409);
  assertEquals(res.body?.error, 'PROMPT_STILL_ACTIVE');
});

Deno.test('supersede_pending when gateway unreachable returns 503 GATEWAY_UNAVAILABLE without expiring', async () => {
  let expiredCalled = false;
  const res = await resolveSupersedePendingPayment({
    activeOrderPayment: makePending(150, 'MPESA'),
    requestedMethodCode: 'MPESA',
    nowMs: 1_700_000_000_000,
    queryGatewayStatus: async () => {
      throw new Error('ECONNREFUSED');
    },
    confirmPaidPayment: async () => ({ ok: true }),
    expirePendingPayment: async () => {
      expiredCalled = true;
    },
  });
  assertEquals(res.action, 'RESPOND');
  assertEquals(res.statusCode, 503);
  assertEquals(res.body?.error, 'GATEWAY_UNAVAILABLE');
  assertEquals(expiredCalled, false);
});
