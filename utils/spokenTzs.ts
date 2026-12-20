export type SpokenLanguage = 'en' | 'sw';

const EN_ONES = [
  'zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine',
  'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen',
];
const EN_TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];

const SW_ONES = [
  'sifuri', 'moja', 'mbili', 'tatu', 'nne', 'tano', 'sita', 'saba', 'nane', 'tisa',
];
const SW_TENS = [
  '', 'kumi', 'ishirini', 'thelathini', 'arobaini', 'hamsini', 'sitini', 'sabini', 'themanini', 'tisini',
];

function underThousandEn(n: number): string {
  const parts: string[] = [];
  const hundreds = Math.floor(n / 100);
  const rem = n % 100;
  if (hundreds > 0) {
    parts.push(`${EN_ONES[hundreds]} hundred`);
  }
  if (rem > 0) {
    if (rem < 20) {
      parts.push(EN_ONES[rem]);
    } else {
      const t = Math.floor(rem / 10);
      const u = rem % 10;
      parts.push(u > 0 ? `${EN_TENS[t]} ${EN_ONES[u]}` : EN_TENS[t]);
    }
  }
  return parts.join(' ');
}

function underThousandSw(n: number): string {
  const parts: string[] = [];
  const hundreds = Math.floor(n / 100);
  const rem = n % 100;
  if (hundreds > 0) {
    parts.push(`mia ${SW_ONES[hundreds]}`);
  }
  if (rem > 0) {
    if (rem < 10) {
      parts.push(SW_ONES[rem]);
    } else if (rem === 10) {
      parts.push('kumi');
    } else if (rem < 20) {
      parts.push(`kumi na ${SW_ONES[rem - 10]}`);
    } else {
      const t = Math.floor(rem / 10);
      const u = rem % 10;
      parts.push(u > 0 ? `${SW_TENS[t]} na ${SW_ONES[u]}` : SW_TENS[t]);
    }
  }
  return parts.join(' na ');
}

export function numberToWordsEn(amount: number): string {
  const n = Math.max(0, Math.round(amount));
  if (n === 0) return 'zero';
  const millions = Math.floor(n / 1_000_000);
  const thousands = Math.floor((n % 1_000_000) / 1_000);
  const rest = n % 1_000;
  const parts: string[] = [];
  if (millions > 0) parts.push(`${underThousandEn(millions)} million`);
  if (thousands > 0) parts.push(`${underThousandEn(thousands)} thousand`);
  if (rest > 0) parts.push(underThousandEn(rest));
  return parts.join(' ');
}

export function numberToWordsSw(amount: number): string {
  const n = Math.max(0, Math.round(amount));
  if (n === 0) return 'sifuri';
  const millions = Math.floor(n / 1_000_000);
  const thousands = Math.floor((n % 1_000_000) / 1_000);
  const rest = n % 1_000;
  const parts: string[] = [];
  if (millions > 0) parts.push(`milioni ${underThousandSw(millions)}`);
  if (thousands > 0) parts.push(`elfu ${underThousandSw(thousands)}`);
  if (rest > 0) parts.push(underThousandSw(rest));
  return parts.join(' na ');
}

export function spokenTzs(amountTzs: number, language: SpokenLanguage): string {
  return language === 'sw' ? numberToWordsSw(amountTzs) : numberToWordsEn(amountTzs);
}

function capitalizeFirst(text: string): string {
  if (!text) return '';
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function buildSpokenNewOrderAnnouncement(params: {
  amountTzs: number;
  fulfillmentType?: string | null;
  language: SpokenLanguage;
}): string {
  const { amountTzs, fulfillmentType, language } = params;
  const words = capitalizeFirst(spokenTzs(amountTzs, language));
  const f = (fulfillmentType || '').toLowerCase();

  if (language === 'sw') {
    const typeLabel =
      f === 'takeaway' || f === 'pickup'
        ? 'Kuchukua'
        : f === 'dine-in' || f === 'dine_in'
        ? 'Kula hapahapa'
        : 'Uwasilishaji';
    return `Oda mpya. ${words}. ${typeLabel}.`;
  }

  const typeLabel =
    f === 'takeaway' || f === 'pickup'
      ? 'Takeaway'
      : f === 'dine-in' || f === 'dine_in'
      ? 'Dine in'
      : 'Delivery';
  return `New order. ${words}. ${typeLabel}.`;
}
