import { hmacSha256Hex, timingSafeEqualText } from './crypto.ts';

function assert(cond: boolean, msg: string) {
  if (!cond) throw new Error(msg);
}

Deno.test('hmacSha256Hex produces deterministic 64-char hex digest', async () => {
  const sig1 = await hmacSha256Hex('test-secret', 'payload-123');
  const sig2 = await hmacSha256Hex('test-secret', 'payload-123');
  const sigOther = await hmacSha256Hex('test-secret', 'payload-456');

  assert(sig1.length === 64, `Expected 64 hex chars, got ${sig1.length}`);
  assert(sig1 === sig2, 'HMAC must be deterministic');
  assert(sig1 !== sigOther, 'Different payload must produce different HMAC');
});

Deno.test('timingSafeEqualText matches identical strings and rejects mismatches', () => {
  assert(timingSafeEqualText('abc123', 'abc123') === true, 'Identical strings must match');
  assert(timingSafeEqualText('abc123', 'abc124') === false, 'Different strings must fail');
  assert(timingSafeEqualText('abc', 'abcd') === false, 'Different lengths must fail');
});
