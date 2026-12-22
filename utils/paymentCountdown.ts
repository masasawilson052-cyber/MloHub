export const PAYMENT_PROMPT_SECONDS = 120;
export const PAYMENT_RESEND_WAIT_SECONDS = 30;

export function computeRemainingSecondsFromCreatedAt(
  createdAtIso?: string | null,
  promptSeconds = PAYMENT_PROMPT_SECONDS,
  nowMs = Date.now()
): number {
  if (!createdAtIso) return promptSeconds;
  const createdMs = Date.parse(createdAtIso);
  if (!Number.isFinite(createdMs)) return promptSeconds;
  const elapsedSec = Math.max(0, Math.floor((nowMs - createdMs) / 1000));
  return Math.max(0, promptSeconds - elapsedSec);
}

export function formatCountdownMMSS(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function shouldShowNoMoneyTaken(
  serverStatus?: string | null,
  gatewayReportedSuccess = false
): boolean {
  if (gatewayReportedSuccess) return false;
  const upper = String(serverStatus || '').toUpperCase();
  return upper === 'FAILED' || upper === 'CANCELLED' || upper === 'EXPIRED';
}

export function maskTanzaniaPhone(phone: string): string {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.length < 6) return phone;
  const local = digits.startsWith('255') ? digits.slice(3) : digits.startsWith('0') ? digits.slice(1) : digits;
  if (local.length < 6) return phone;
  return `+255 ${local.slice(0, 3)} ••• ${local.slice(-3)}`;
}
