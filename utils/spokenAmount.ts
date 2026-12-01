/**
 * Converts integer TZS amounts into natural spoken phrases in English and Swahili
 * for kitchen new-order voice alerts.
 *
 * PRIVACY RULE: Never include customer name, phone, or address in voice lines.
 */

const EN_ONES = [
  '',
  'one',
  'two',
  'three',
  'four',
  'five',
  'six',
  'seven',
  'eight',
  'nine',
  'ten',
  'eleven',
  'twelve',
  'thirteen',
  'fourteen',
  'fifteen',
  'sixteen',
  'seventeen',
  'eighteen',
  'nineteen',
];

const EN_TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];

const SW_ONES = ['', 'moja', 'mbili', 'tatu', 'nne', 'tano', 'sita', 'saba', 'nane', 'tisa'];
const SW_TENS = [
  '',
  'kumi',
  'ishirini',
  'thelathini',
  'arobaini',
  'hamsini',
  'sitini',
  'sabini',
  'themanini',
  'tisini',
];

function numberToEnglishUnder1000(n: number): string {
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
      const o = rem % 10;
      parts.push(o > 0 ? `${EN_TENS[t]} ${EN_ONES[o]}` : EN_TENS[t]);
    }
  }
  return parts.join(' ').trim();
}

export function amountToEnglishWords(rawAmount: number): string {
  const amount = Math.max(0, Math.round(Number(rawAmount) || 0));
  if (amount === 0) return 'zero';

  const parts: string[] = [];
  const millions = Math.floor(amount / 1_000_000);
  const thousands = Math.floor((amount % 1_000_000) / 1_000);
  const rest = amount % 1_000;

  if (millions > 0) {
    parts.push(`${numberToEnglishUnder1000(millions)} million`);
  }
  if (thousands > 0) {
    parts.push(`${numberToEnglishUnder1000(thousands)} thousand`);
  }
  if (rest > 0) {
    parts.push(numberToEnglishUnder1000(rest));
  }
  return parts.join(' ').trim();
}

function numberToSwahiliUnder100(n: number): string {
  if (n <= 0) return '';
  if (n < 10) return SW_ONES[n];
  const t = Math.floor(n / 10);
  const o = n % 10;
  return o > 0 ? `${SW_TENS[t]} na ${SW_ONES[o]}` : SW_TENS[t];
}

function numberToSwahiliUnder1000(n: number): string {
  if (n <= 0) return '';
  const hundreds = Math.floor(n / 100);
  const rem = n % 100;
  const parts: string[] = [];
  if (hundreds > 0) {
    parts.push(`mia ${SW_ONES[hundreds]}`);
  }
  if (rem > 0) {
    parts.push(numberToSwahiliUnder100(rem));
  }
  return parts.join(' na ').trim();
}

export function amountToSwahiliWords(rawAmount: number): string {
  const amount = Math.max(0, Math.round(Number(rawAmount) || 0));
  if (amount === 0) return 'sifuri';

  const parts: string[] = [];
  const millions = Math.floor(amount / 1_000_000);
  const thousands = Math.floor((amount % 1_000_000) / 1_000);
  const rest = amount % 1_000;

  if (millions > 0) {
    parts.push(`milioni ${numberToSwahiliUnder1000(millions)}`);
  }
  if (thousands > 0) {
    parts.push(`elfu ${numberToSwahiliUnder1000(thousands)}`);
  }
  if (rest > 0) {
    parts.push(numberToSwahiliUnder1000(rest));
  }
  return parts.join(' na ').trim();
}

/**
 * Builds the privacy-safe voice line for a new paid order (amount only).
 */
export function buildNewOrderVoiceLine(
  amountTzs: number,
  language: 'en' | 'sw',
  pendingCount: number = 1
): string {
  const safeAmount = Math.max(0, Math.round(Number(amountTzs) || 0));
  if (language === 'sw') {
    const amountWords = amountToSwahiliWords(safeAmount);
    if (pendingCount > 1) {
      return `Maagizo ${pendingCount} mapya, ${amountWords}`;
    }
    return `Agizo jipya, ${amountWords}`;
  }

  const amountWords = amountToEnglishWords(safeAmount);
  if (pendingCount > 1) {
    return `${pendingCount} new orders, ${amountWords} shillings`;
  }
  return `New order, ${amountWords} shillings`;
}
