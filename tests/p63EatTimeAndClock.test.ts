import {
  addEatDays,
  eatDateStr,
  eatHour,
  eatWeekday,
  endOfEatMonth,
  formatSwahiliClock,
  serverNow,
  setServerClockOffsetMs,
  setSwahiliTimeEnabled,
  startOfEatDay,
  startOfEatMonth,
  syncServerClock,
} from '../utils/eatTime';
import { formatTimeOnly, formatTzs } from '../utils/format';
import { computeOrderAcceptRemainingSeconds } from '../utils/eatTime';
import * as formatters from '../utils/formatters';

function assert(cond: boolean, msg: string) {
  if (!cond) throw new Error(msg);
}

export async function runP63EatTimeAndClockSuite(): Promise<{ passed: number; failed: number }> {
  const results: Array<{ name: string; pass: boolean; error?: string }> = [];
  const check = async (name: string, fn: () => void | Promise<void>) => {
    try {
      await fn();
      results.push({ name, pass: true });
    } catch (e: any) {
      results.push({ name, pass: false, error: e?.message || String(e) });
    }
  };

  await check('1. Month edge: 31 Dec 23:30 EAT is December; 1 Jan 00:10 EAT is January', () => {
    const dec31Eat2330 = new Date('2026-12-31T20:30:00.000Z');
    const jan1Eat0010 = new Date('2026-12-31T21:10:00.000Z');

    assert(eatDateStr(dec31Eat2330) === '2026-12-31', `Expected 2026-12-31, got ${eatDateStr(dec31Eat2330)}`);
    assert(eatHour(dec31Eat2330) === 23, `Expected 23, got ${eatHour(dec31Eat2330)}`);
    assert(startOfEatMonth(dec31Eat2330).toISOString() === '2026-11-30T21:00:00.000Z', 'Dec start mismatch');
    assert(endOfEatMonth(dec31Eat2330).toISOString() === '2026-12-31T20:59:59.999Z', 'Dec end mismatch');

    assert(eatDateStr(jan1Eat0010) === '2027-01-01', `Expected 2027-01-01, got ${eatDateStr(jan1Eat0010)}`);
    assert(eatHour(jan1Eat0010) === 0, `Expected 0, got ${eatHour(jan1Eat0010)}`);
    assert(startOfEatMonth(jan1Eat0010).toISOString() === '2026-12-31T21:00:00.000Z', 'Jan start mismatch');
    assert(startOfEatDay(jan1Eat0010).toISOString() === '2026-12-31T21:00:00.000Z', 'Jan 1 day start mismatch');
    assert(eatWeekday(jan1Eat0010) === 5, `Expected Friday (5), got ${eatWeekday(jan1Eat0010)}`);
    assert(eatDateStr(addEatDays(jan1Eat0010, 1)) === '2027-01-02', 'addEatDays mismatch');
  });

  await check('2. Server clock offset corrects countdown when phone clock is 10 minutes fast', async () => {
    try {
      const realServerMs = Date.now() - 10 * 60 * 1000;
      const offset = await syncServerClock(async () => new Date(realServerMs).toISOString());
      assert(Math.abs(offset + 600_000) < 2000, `Expected ~ -600000ms offset, got ${offset}`);

      const targetAtTwoMin = realServerMs + 120_000;
      const remainingSec = Math.round((targetAtTwoMin - serverNow()) / 1000);
      assert(remainingSec >= 118 && remainingSec <= 122, `Expected ~120s countdown, got ${remainingSec}s`);
    } finally {
      setServerClockOffsetMs(0);
    }
  });

  await check('3. Swahili time formatting matches all required boundaries', () => {
    try {
      assert(formatSwahiliClock(7, 0) === 'saa 1 asubuhi', `07:00 got ${formatSwahiliClock(7, 0)}`);
      assert(formatSwahiliClock(6, 0) === 'saa 12 asubuhi', `06:00 got ${formatSwahiliClock(6, 0)}`);
      assert(formatSwahiliClock(13, 40) === 'saa 7:40 mchana', `13:40 got ${formatSwahiliClock(13, 40)}`);
      assert(formatSwahiliClock(18, 0) === 'saa 12 jioni', `18:00 got ${formatSwahiliClock(18, 0)}`);
      assert(formatSwahiliClock(0, 30) === 'saa 6:30 usiku', `00:30 got ${formatSwahiliClock(0, 30)}`);

      const sampleUtc = '2026-12-16T10:40:00.000Z'; // 13:40 EAT
      setSwahiliTimeEnabled(false);
      assert(formatTimeOnly(sampleUtc, 'sw') === '13:40', 'Swahili time OFF should show 13:40');

      setSwahiliTimeEnabled(true);
      assert(
        formatTimeOnly(sampleUtc, 'sw') === '13:40 (saa 7:40 mchana)',
        `Swahili time ON got ${formatTimeOnly(sampleUtc, 'sw')}`,
      );
      assert(formatTimeOnly(sampleUtc, 'en') === '13:40', 'English should not show Swahili time');
    } finally {
      setSwahiliTimeEnabled(false);
    }
  });

  await check('4. isOpenNow removed from utils/formatters.ts and formatTzs formats money', () => {
    assert(!('isOpenNow' in formatters), 'isOpenNow must be removed from utils/formatters.ts');
    assert(formatTzs(12500) === 'TZS 12,500', `formatTzs(12500) got ${formatTzs(12500)}`);
  });

  await check('5. OrderAcceptCountdown shows server remaining time when phone clock is 10 minutes fast', async () => {
    try {
      const realServerMs = Date.now() - 10 * 60 * 1000;
      await syncServerClock(async () => new Date(realServerMs).toISOString());
      const acceptByAt = new Date(realServerMs + 180_000).toISOString(); // 3 min left on server
      const rem = computeOrderAcceptRemainingSeconds(acceptByAt);
      assert(rem !== null && rem >= 178 && rem <= 182, `Expected ~180s remaining, got ${rem}`);
    } finally {
      setServerClockOffsetMs(0);
    }
  });

  const failed = results.filter((r) => !r.pass);
  console.log(`\nPrompt P6-3 Suite: ${results.length - failed.length} passed, ${failed.length} failed`);
  for (const f of failed) {
    console.error(`  FAIL: ${f.name}: ${f.error}`);
  }
  return { passed: results.length - failed.length, failed: failed.length };
}

if (require.main === module) {
  runP63EatTimeAndClockSuite().then((res) => {
    if (res.failed > 0) process.exit(1);
  });
}
