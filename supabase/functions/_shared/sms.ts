// Tanzanian Telecom Prefixes & Carrier Detection
export function detectCarrier(subscriber9: string): string {
  const p = subscriber9.substring(0, 2);
  if (['74', '75', '76'].includes(p)) return 'Vodacom M-Pesa';
  if (['68', '69', '78', '79'].includes(p)) return 'Airtel Money';
  if (['65', '67', '71'].includes(p)) return 'Mixx by Yas (Tigo)';
  if (['61', '62'].includes(p)) return 'HaloPesa (Halotel)';
  if (p === '73') return 'TTCL';
  if (p === '77') return 'Zantel';
  return 'Unknown';
}

export interface NormalizedPhone {
  valid: boolean;
  e164?: string;
  carrierDigits?: string;
  carrier?: string;
  masked?: string;
  error?: string;
}

export function normalizePhone(raw: string): NormalizedPhone {
  const digits = (raw || '').replace(/[^0-9]/g, '');
  let sub9 = '';
  if (digits.startsWith('255') && digits.length === 12) {
    sub9 = digits.substring(3);
  } else if (digits.startsWith('0') && digits.length === 10) {
    sub9 = digits.substring(1);
  } else if (digits.length === 9 && (digits.startsWith('6') || digits.startsWith('7'))) {
    sub9 = digits;
  } else {
    return { valid: false, error: 'Invalid Tanzanian phone length' };
  }

  const carrier = detectCarrier(sub9);
  return {
    valid: carrier !== 'Unknown',
    e164: `+255${sub9}`,
    carrierDigits: `255${sub9}`,
    carrier,
    masked: `+255 ${sub9.substring(0, 2)} ••• ${sub9.substring(5)}`,
  };
}

// Basic GSM 7-bit character set mapping
const GSM7_BASIC = new Set(
  "@\u00A3$\u00A5\u00E8\u00E9\u00F9\u00EC\u00F2\u00C7\n\u00D8\u00F8\r\u00C5\u00E5\u0394_\u03A6\u0393\u039B\u03A9\u03A0\u03A8\u03A3\u0398\u039E\u00C6\u00E6\u00DF\u00C9 !\"#\u00A4%&'()*+,-./0123456789:;<=>?\u00A1ABCDEFGHIJKLMNOPQRSTUVWXYZ\u00C4\u00D6\u00D1\u00DC\u00A7\u00BFabcdefghijklmnopqrstuvwxyz\u00E4\u00F6\u00F1\u00FC\u00E0"
);

// Common replacement map for non-GSM characters
const REPLACEMENTS: Record<string, string> = {
  '\u2018': "'",
  '\u2019': "'",
  '\u201C': '"',
  '\u201D': '"',
  '\u2013': '-',
  '\u2014': '-',
  '\u2026': '...',
  '\u00AB': '"',
  '\u00BB': '"',
};

export function sanitizeGsm7(text: string): { sanitized: string; length: number; isGsm7: boolean; exceedsLimit: boolean } {
  let cleaned = '';
  for (const char of text) {
    if (REPLACEMENTS[char]) {
      cleaned += REPLACEMENTS[char];
    } else if (GSM7_BASIC.has(char)) {
      cleaned += char;
    } else {
      // Normalize accents to closest ASCII or strip
      const normalized = char.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      if (GSM7_BASIC.has(normalized)) {
        cleaned += normalized;
      } else {
        cleaned += '?';
      }
    }
  }

  const length = cleaned.length;
  return {
    sanitized: cleaned,
    length,
    isGsm7: true,
    exceedsLimit: length > 160,
  };
}

export interface SendSmsParams {
  to: string;
  text: string;
  senderId?: string;
}

export interface SendSmsResult {
  success: boolean;
  messageId?: string;
  error?: string;
  provider: string;
  carrier: string;
  carrierDigits?: string;
  e164?: string;
}

export async function sendSms(params: SendSmsParams): Promise<SendSmsResult> {
  const norm = normalizePhone(params.to);
  if (!norm.valid || !norm.carrierDigits || !norm.carrier || !norm.e164) {
    return {
      success: false,
      error: norm.error || 'Invalid Tanzanian phone number',
      provider: 'NONE',
      carrier: 'Unknown',
    };
  }

  const { sanitized, exceedsLimit } = sanitizeGsm7(params.text);
  if (exceedsLimit) {
    console.warn(`[SMS] Warning: SMS length ${sanitized.length} exceeds standard 160 GSM-7 character limit`);
  }

  // @ts-ignore
  const smsProvider = (Deno.env.get('SMS_PROVIDER') || '').toLowerCase();
  if (!['beem', 'nextsms'].includes(smsProvider)) {
    throw new Error('A real SMS_PROVIDER (beem or nextsms) must be configured.');
  }

  let messageId = '';

  if (smsProvider === 'nextsms') {
    // @ts-ignore
    const username = Deno.env.get('NEXTSMS_USERNAME');
    // @ts-ignore
    const password = Deno.env.get('NEXTSMS_PASSWORD');
    // @ts-ignore
    const senderId = params.senderId || Deno.env.get('NEXTSMS_SENDER_ID') || 'MLOHUB';

    if (!username || !password) {
      throw new Error('SMS credentials are missing.');
    }

    const auth = btoa(`${username}:${password}`);
    const res = await fetch('https://messaging-service.co.tz/api/sms/v1/text/single', {
      method: 'POST',
      headers: {
        'Authorization': `Basic ${auth}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ from: senderId, to: norm.carrierDigits, text: sanitized }),
    });

    const d = await res.json().catch(() => ({}));
    if (!res.ok || d?.messages?.[0]?.status?.groupId !== 1 || !d?.messages?.[0]?.messageId) {
      throw new Error(`SMS provider rejected the request. Details: ${JSON.stringify(d)}`);
    }
    messageId = d.messages[0].messageId;
  } else if (smsProvider === 'beem') {
    // @ts-ignore
    const apiKey = Deno.env.get('BEEM_API_KEY');
    // @ts-ignore
    const secretKey = Deno.env.get('BEEM_SECRET_KEY');
    // @ts-ignore
    const senderId = params.senderId || Deno.env.get('BEEM_SENDER_ID') || 'INFO';

    if (!apiKey || !secretKey) {
      throw new Error('SMS credentials are missing.');
    }

    const auth = btoa(`${apiKey}:${secretKey}`);
    const res = await fetch('https://apisms.beem.africa/v1/send', {
      method: 'POST',
      headers: {
        'Authorization': `Basic ${auth}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        source_addr: senderId,
        schedule_time: '',
        encoding: 0,
        message: sanitized,
        recipients: [{ recipient_id: '1', dest_addr: norm.carrierDigits }],
      }),
    });

    const d = await res.json().catch(() => ({}));
    if (!res.ok || !(d?.code === 100 || d?.successful === true || d?.data?.valid > 0) || !(d?.request_id || d?.message_id)) {
      throw new Error(`SMS provider rejected the request. Details: ${JSON.stringify(d)}`);
    }
    messageId = String(d.request_id || d.message_id);
  }

  if (!messageId) {
    throw new Error('SMS was not accepted by the provider.');
  }

  return {
    success: true,
    messageId,
    provider: smsProvider.toUpperCase(),
    carrier: norm.carrier,
    carrierDigits: norm.carrierDigits,
    e164: norm.e164,
  };
}
