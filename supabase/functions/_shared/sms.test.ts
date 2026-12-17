import { normalizePhone, detectCarrier, sanitizeGsm7 } from './sms.ts';

function assert(cond: boolean, msg: string) {
  if (!cond) throw new Error(msg);
}

Deno.test('normalizePhone normalizes 07xx, 2557xx, and 9-digit TZ numbers', () => {
  const a = normalizePhone('0754 123 456');
  assert(a.valid === true && a.e164 === '+255754123456' && a.carrier === 'Vodacom M-Pesa', '0754 failed');

  const b = normalizePhone('+255784111222');
  assert(b.valid === true && b.e164 === '+255784111222' && b.carrier === 'Airtel Money', '+255784 failed');

  const c = normalizePhone('712333444');
  assert(c.valid === true && c.e164 === '+255712333444' && c.carrier === 'Mixx by Yas (Tigo)', '9-digit failed');

  const bad = normalizePhone('12345');
  assert(bad.valid === false, 'Short number must be invalid');
});

Deno.test('detectCarrier identifies HaloPesa and TTCL prefixes', () => {
  assert(detectCarrier('621000000') === 'HaloPesa (Halotel)', '62 must be HaloPesa');
  assert(detectCarrier('731000000') === 'TTCL', '73 must be TTCL');
});

Deno.test('sanitizeGsm7 replaces smart punctuation cleanly', () => {
  const res = sanitizeGsm7('Order \u201C#123\u201D \u2014 ready!');
  assert(res.sanitized === 'Order "#123" - ready!', `Unexpected sanitized text: ${res.sanitized}`);
});
