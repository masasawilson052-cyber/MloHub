export function resolveWebHost(rawHost?: string | null): string {
  const cleaned = String(rawHost || 'mlohub.co.tz')
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/\/+$/, '');
  return cleaned || 'mlohub.co.tz';
}

export function buildSmsText(otp: string, lang: 'sw' | 'en', webHost?: string | null): string {
  const host = resolveWebHost(webHost);
  const webOtpLine = `@${host} #${otp}`;
  if (lang === 'en') {
    return `MloHub: Your code is ${otp}. Never share it.\n${webOtpLine}`;
  }
  return `MloHub: Nambari yako ya kuthibitisha ni ${otp}. Usimpe mtu yeyote.\n${webOtpLine}`;
}
