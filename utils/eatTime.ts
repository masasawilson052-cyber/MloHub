/**
 * Africa/Dar_es_Salaam (EAT, UTC+3, no DST) time helpers, server clock sync,
 * and optional Swahili clock formatting (Prompt P6-3).
 */

import { captureMonitoringMessage } from '../lib/monitoring';
import { log } from '../lib/log';

export const EAT_TIMEZONE = 'Africa/Dar_es_Salaam';
export const EAT_OFFSET_MS = 3 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const CLOCK_SKEW_WARN_MS = 2 * 60 * 1000;

let serverClockOffsetMs = 0;
let swahiliTimeEnabled = false;
let clockSkewReportedThisSession = false;

export function setServerClockOffsetMs(offsetMs: number): void {
  serverClockOffsetMs = Number.isFinite(offsetMs) ? Math.round(offsetMs) : 0;
}

export function getServerClockOffsetMs(): number {
  return serverClockOffsetMs;
}

export function serverNow(): number {
  return Date.now() + serverClockOffsetMs;
}

export async function syncServerClock(fetchServerIso: () => Promise<string | null | undefined>): Promise<number> {
  const reqStart = Date.now();
  const iso = await fetchServerIso();
  const reqEnd = Date.now();
  if (!iso) return serverClockOffsetMs;
  const serverMs = new Date(iso).getTime();
  if (!Number.isFinite(serverMs)) return serverClockOffsetMs;

  const midpoint = reqStart + Math.round((reqEnd - reqStart) / 2);
  const offset = serverMs - midpoint;
  setServerClockOffsetMs(offset);

  if (Math.abs(offset) > CLOCK_SKEW_WARN_MS) {
    const offsetSec = Math.round(offset / 1000);
    log.warn(`[ServerClock] Device clock skew detected: ${offsetSec}s`);
    if (!clockSkewReportedThisSession) {
      clockSkewReportedThisSession = true;
      captureMonitoringMessage('Server clock skew exceeds 2 minutes', 'warning', {
        offsetSeconds: offsetSec,
      });
    }
  }
  return offset;
}

export function setSwahiliTimeEnabled(enabled: boolean): void {
  swahiliTimeEnabled = Boolean(enabled);
}

export function isSwahiliTimeEnabled(): boolean {
  return swahiliTimeEnabled;
}

function resolveShiftedEatDate(input?: string | Date | number): Date {
  const baseMs =
    input === undefined
      ? serverNow()
      : input instanceof Date
      ? input.getTime()
      : new Date(input).getTime();
  const safeMs = Number.isFinite(baseMs) ? baseMs : serverNow();
  return new Date(safeMs + EAT_OFFSET_MS);
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

export function eatHour(input?: string | Date | number): number {
  return resolveShiftedEatDate(input).getUTCHours();
}

export function eatMinute(input?: string | Date | number): number {
  return resolveShiftedEatDate(input).getUTCMinutes();
}

export function eatWeekday(input?: string | Date | number): number {
  return resolveShiftedEatDate(input).getUTCDay();
}

export function eatYear(input?: string | Date | number): number {
  return resolveShiftedEatDate(input).getUTCFullYear();
}

export function eatMonthIndex(input?: string | Date | number): number {
  return resolveShiftedEatDate(input).getUTCMonth();
}

export function eatDayOfMonth(input?: string | Date | number): number {
  return resolveShiftedEatDate(input).getUTCDate();
}

export function eatDateStr(input?: string | Date | number): string {
  const d = resolveShiftedEatDate(input);
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
}

export function startOfEatDay(input?: string | Date | number): Date {
  const d = resolveShiftedEatDate(input);
  const utcMs = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 0, 0, 0, 0) - EAT_OFFSET_MS;
  return new Date(utcMs);
}

export function startOfEatMonth(input?: string | Date | number): Date {
  const d = resolveShiftedEatDate(input);
  const utcMs = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1, 0, 0, 0, 0) - EAT_OFFSET_MS;
  return new Date(utcMs);
}

export function endOfEatMonth(input?: string | Date | number): Date {
  const d = resolveShiftedEatDate(input);
  const utcMs = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0, 23, 59, 59, 999) - EAT_OFFSET_MS;
  return new Date(utcMs);
}

export function addEatDays(input: string | Date | number, days: number): Date {
  const baseMs =
    input instanceof Date ? input.getTime() : new Date(input).getTime();
  const safeMs = Number.isFinite(baseMs) ? baseMs : serverNow();
  return new Date(safeMs + days * DAY_MS);
}

export interface SwahiliPeriodRule {
  period: 'alfajiri' | 'asubuhi' | 'mchana' | 'jioni' | 'usiku';
  startHour: number;
  endHour: number;
}

/**
 * Single authoritative table for Swahili day periods (P6-3).
 * alfajiri 04-05, asubuhi 06-11, mchana 12-15, jioni 16-18, usiku 19-03.
 */
export const SWAHILI_DAY_PERIODS: SwahiliPeriodRule[] = [
  { period: 'alfajiri', startHour: 4, endHour: 5 },
  { period: 'asubuhi', startHour: 6, endHour: 11 },
  { period: 'mchana', startHour: 12, endHour: 15 },
  { period: 'jioni', startHour: 16, endHour: 18 },
  { period: 'usiku', startHour: 19, endHour: 23 },
  { period: 'usiku', startHour: 0, endHour: 3 },
];

export function getSwahiliDayPeriod(hour24: number): SwahiliPeriodRule['period'] {
  const h = ((Math.floor(hour24) % 24) + 24) % 24;
  const match = SWAHILI_DAY_PERIODS.find((r) => h >= r.startHour && h <= r.endHour);
  return match ? match.period : 'usiku';
}

export function formatSwahiliClock(hour24: number, minute: number): string {
  const h = ((Math.floor(hour24) % 24) + 24) % 24;
  const m = ((Math.floor(minute) % 60) + 60) % 60;
  const swahiliHour = (h + 6) % 12 || 12;
  const period = getSwahiliDayPeriod(h);
  const minutePart = m > 0 ? `:${pad2(m)}` : '';
  return `saa ${swahiliHour}${minutePart} ${period}`;
}

export function computeOrderAcceptRemainingSeconds(
  acceptByAt?: string,
  nowMs: number = serverNow(),
): number | null {
  if (!acceptByAt) return null;
  const deadlineMs = new Date(acceptByAt).getTime();
  if (!Number.isFinite(deadlineMs)) return null;
  return Math.max(0, Math.floor((deadlineMs - nowMs) / 1000));
}
