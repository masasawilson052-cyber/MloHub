export function extractClientIp(headers: Record<string, string | undefined>): string {
  const cfIp = (headers['cf-connecting-ip'] || '').trim();
  if (cfIp) return cfIp;

  const realIp = (headers['x-real-ip'] || '').trim();
  if (realIp) return realIp;

  const fwd = (headers['x-forwarded-for'] || '').trim();
  if (fwd) {
    return fwd.split(',')[0].trim();
  }

  return '';
}

function ipToInt(ip: string): number | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let num = 0;
  for (const part of parts) {
    const n = Number(part);
    if (!Number.isInteger(n) || n < 0 || n > 255) return null;
    num = (num << 8) | n;
  }
  return num >>> 0;
}

function matchesCidrOrIp(clientIp: string, entry: string): boolean {
  const trimmed = entry.trim();
  if (!trimmed) return false;
  if (!trimmed.includes('/')) {
    return clientIp === trimmed;
  }
  const [netIp, prefixStr] = trimmed.split('/');
  const prefix = Number(prefixStr);
  const clientInt = ipToInt(clientIp);
  const netInt = ipToInt(netIp);
  if (clientInt === null || netInt === null || !Number.isInteger(prefix) || prefix < 0 || prefix > 32) {
    return false;
  }
  const mask = prefix === 0 ? 0 : (~0 << (32 - prefix)) >>> 0;
  return (clientInt & mask) === (netInt & mask);
}

export function isWebhookIpAllowed(
  clientIp: string,
  allowedIpsConfig: string | undefined,
  appEnv: string
): { allowed: boolean; errorCode?: 'WEBHOOK_IP_NOT_ALLOWED' | 'WEBHOOK_IP_ALLOWLIST_NOT_CONFIGURED' } {
  const list = (allowedIpsConfig || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  if (list.length === 0) {
    if (appEnv.toLowerCase() === 'production') {
      return { allowed: false, errorCode: 'WEBHOOK_IP_ALLOWLIST_NOT_CONFIGURED' };
    }
    return { allowed: true };
  }

  if (!clientIp) {
    return { allowed: false, errorCode: 'WEBHOOK_IP_NOT_ALLOWED' };
  }

  const matched = list.some((entry) => matchesCidrOrIp(clientIp, entry));
  return matched ? { allowed: true } : { allowed: false, errorCode: 'WEBHOOK_IP_NOT_ALLOWED' };
}
