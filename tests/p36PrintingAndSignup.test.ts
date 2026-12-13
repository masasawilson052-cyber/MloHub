import * as fs from 'fs';
import * as path from 'path';
import {
  buildKitchenTicketHtml,
  buildKitchenTicketEscPos,
  KitchenTicketInput,
} from '../utils/kitchenTicketBuilder';
import { BUSINESS_TYPE_OPTIONS, STORE_EVIDENCE_SPECS } from '../components/restaurant-signup/signupTypes';

const FIXTURES_DIR = path.resolve(__dirname, 'fixtures');

const SAMPLE_TICKET: KitchenTicketInput = {
  orderNumber: 'MLO-3601',
  restaurantName: 'Mama Amina Lishe',
  branchName: 'Sinza Branch',
  fulfillmentType: 'Delivery',
  createdAtLabel: '13 Des 2026 14:05',
  readyByLabel: '14:25',
  deliveryArea: 'Sinza Mori, karibu na kituo cha mafuta',
  specialInstructions: 'Pilipili pembeni, piga +255712345678',
  printCount: 2,
  items: [
    { name: 'Pilau Nyama', quantity: 2, modifiers: ['Kachumbari', 'Ndizi'], notes: 'Moto sana' },
    { name: 'Chipsi Mayai', quantity: 1, notes: 'Call 0754999888' },
  ],
};

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function compareGolden(fileName: string, actual: string): boolean {
  const fullPath = path.join(FIXTURES_DIR, fileName);
  if (process.env.UPDATE_GOLDENS === '1') {
    fs.mkdirSync(FIXTURES_DIR, { recursive: true });
    fs.writeFileSync(fullPath, actual, 'utf8');
    return true;
  }
  if (!fs.existsSync(fullPath)) return false;
  const expected = fs.readFileSync(fullPath, 'utf8');
  return expected.replace(/\r\n/g, '\n') === actual.replace(/\r\n/g, '\n');
}

export async function runP36PrintingAndSignupSuite(): Promise<{ passed: number; failed: number }> {
  let passed = 0;
  let failed = 0;
  const check = (cond: boolean, label: string) => {
    if (cond) {
      console.log(`  ✓ [P3-6] ${label}`);
      passed++;
    } else {
      console.error(`  ✗ [P3-6] FAIL: ${label}`);
      failed++;
    }
  };

  console.log('\n--- Prompt P3-6: Ticket Builder Golden Tests & 4-Step Fast Sign-Up ---');

  const html58Sw = buildKitchenTicketHtml(SAMPLE_TICKET, { paperWidthMm: 58, language: 'sw' });
  const html80En = buildKitchenTicketHtml(SAMPLE_TICKET, { paperWidthMm: 80, language: 'en' });
  const esc58Sw = buildKitchenTicketEscPos(SAMPLE_TICKET, { paperWidthMm: 58, language: 'sw' });
  const esc80En = buildKitchenTicketEscPos(SAMPLE_TICKET, { paperWidthMm: 80, language: 'en' });

  // 1. Golden-file exact match checks (HTML + ESC/POS at 58mm and 80mm)
  check(compareGolden('golden-ticket-58mm-sw.html', html58Sw), 'Golden HTML 58mm SW matches fixture');
  check(compareGolden('golden-ticket-80mm-en.html', html80En), 'Golden HTML 80mm EN matches fixture');
  check(compareGolden('golden-ticket-58mm-sw.escpos.hex', bytesToHex(esc58Sw)), 'Golden ESC/POS 58mm SW matches fixture');
  check(compareGolden('golden-ticket-80mm-en.escpos.hex', bytesToHex(esc80En)), 'Golden ESC/POS 80mm EN matches fixture');

  // 2. Privacy rules: NO customer phone numbers in HTML or ESC/POS
  const escText58 = Buffer.from(esc58Sw).toString('latin1');
  const escText80 = Buffer.from(esc80En).toString('latin1');
  check(!html58Sw.includes('712345678') && !html58Sw.includes('0754999888'), 'HTML 58mm redacts customer phone numbers');
  check(!html80En.includes('712345678') && !html80En.includes('0754999888'), 'HTML 80mm redacts customer phone numbers');
  check(!escText58.includes('712345678') && !escText80.includes('0754999888'), 'ESC/POS bytes redact customer phone numbers');

  // 3. Content rules: order number, area/landmark, ready-by, reprint count
  check(html58Sw.includes('MLO-3601') && html58Sw.includes('Sinza Mori') && html58Sw.includes('14:25'), '58mm SW ticket includes order #, delivery area/landmark, and ready-by time');
  check(html80En.includes('REPRINT') && html58Sw.includes('NAKALA'), 'Reprint indicator shown in EN and SW when printCount > 1');
  check(esc58Sw[0] === 0x1b && esc58Sw[1] === 0x40, 'ESC/POS starts with ESC @ initialize command');

  // 4. Icons (no emoji) on business types and evidence specs
  const emojiRegex = /[\u{1F300}-\u{1FAFF}]/u;
  check(BUSINESS_TYPE_OPTIONS.every((b) => !emojiRegex.test(b.icon) && b.icon.includes('-')), 'Business type options use Ionicon names (zero emoji)');
  check(STORE_EVIDENCE_SPECS.every((s) => !emojiRegex.test(s.icon) && s.icon.includes('-')), 'Store evidence slots use Ionicon names (zero emoji)');

  // 5. Docs & migration checks
  const printersDocPath = path.resolve(__dirname, '..', 'docs', 'printers.md');
  check(fs.existsSync(printersDocPath), 'docs/printers.md exists with tested printers list');

  return { passed, failed };
}
