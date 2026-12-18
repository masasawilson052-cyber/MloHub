import { assertEquals, assertMatch } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { scrubEdgePii, withObserve } from './observe.ts';

Deno.test('withObserve sets x-request-id and logs one JSON line on success', async () => {
  const logs: string[] = [];
  const wrapped = withObserve(
    'test-fn',
    () => new Response(JSON.stringify({ ok: true }), { status: 200 }),
    { logLine: (line) => logs.push(line), getDsn: () => undefined }
  );

  const req = new Request('https://example.com/fn', {
    headers: { 'x-request-id': 'req-12345' },
  });
  const res = await wrapped(req);

  assertEquals(res.status, 200);
  assertEquals(res.headers.get('x-request-id'), 'req-12345');
  assertEquals(logs.length, 1);
  const parsed = JSON.parse(logs[0]);
  assertEquals(parsed.fn, 'test-fn');
  assertEquals(parsed.request_id, 'req-12345');
  assertEquals(parsed.status, 200);
  assertEquals(typeof parsed.ms, 'number');
  assertEquals(parsed.error_code, undefined);
});

Deno.test('withObserve generates x-request-id, logs error_code, and scrubs PII for Sentry on thrown error', async () => {
  const logs: string[] = [];
  const sentBodies: string[] = [];
  const wrapped = withObserve(
    'staging-test-payment',
    () => {
      throw new Error('Failed for +255712345678 and user@example.com');
    },
    {
      logLine: (line) => logs.push(line),
      getDsn: () => 'https://publickey123@o1.ingest.sentry.io/456',
      fetchImpl: async (_url, init) => {
        sentBodies.push(String(init?.body || ''));
        return new Response('{}', { status: 200 });
      },
    }
  );

  const req = new Request('https://example.com/staging-test-payment');
  const res = await wrapped(req);
  await new Promise((r) => setTimeout(r, 20));

  assertEquals(res.status, 500);
  const reqId = res.headers.get('x-request-id') || '';
  assertMatch(reqId, /^[0-9a-f-]{16,}$/i);
  assertEquals(logs.length, 1);
  const parsed = JSON.parse(logs[0]);
  assertEquals(parsed.fn, 'staging-test-payment');
  assertEquals(parsed.request_id, reqId);
  assertEquals(parsed.status, 500);
  assertEquals(parsed.error_code, 'Error');

  assertEquals(sentBodies.length, 1);
  assertEquals(sentBodies[0].includes('+255712345678'), false);
  assertEquals(sentBodies[0].includes('user@example.com'), false);
  assertEquals(sentBodies[0].includes(reqId), true);
  assertEquals(scrubEdgePii('0712 345 678'), '[phone]');
});
