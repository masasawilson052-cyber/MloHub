import { assert, assertEquals } from 'jsr:@std/assert';
import { buildSmsText } from './smsTemplate.ts';

Deno.test('buildSmsText EN and SW are <= 160 chars and end with WebOTP line', () => {
  const otp = '482913';
  const host = 'mlohub.co.tz';
  const en = buildSmsText(otp, 'en', host);
  const sw = buildSmsText(otp, 'sw', host);

  assert(en.length <= 160, `EN too long: ${en.length}`);
  assert(sw.length <= 160, `SW too long: ${sw.length}`);
  assertEquals(en.endsWith(`@${host} #${otp}`), true);
  assertEquals(sw.endsWith(`@${host} #${otp}`), true);
});
