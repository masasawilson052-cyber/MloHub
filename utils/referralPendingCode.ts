import { authStorage } from '../lib/authStorage';
import { normalizeReferralCode } from './referralDeepLink';

const PENDING_REF_KEY = '@mlohub_pending_ref_code';

export async function savePendingReferralCode(rawCode: string | null | undefined): Promise<void> {
  const normalized = normalizeReferralCode(rawCode);
  if (!normalized) return;
  try {
    await authStorage.setItem(PENDING_REF_KEY, normalized);
  } catch {
    // Ignore storage error
  }
}

export async function getPendingReferralCode(): Promise<string | null> {
  try {
    const raw = await authStorage.getItem(PENDING_REF_KEY);
    return normalizeReferralCode(raw);
  } catch {
    return null;
  }
}

export async function clearPendingReferralCode(): Promise<void> {
  try {
    await authStorage.removeItem(PENDING_REF_KEY);
  } catch {
    // Ignore storage error
  }
}
