import fs from 'node:fs';
import { chromium } from 'playwright';
import { TRACE_DIR } from './helpers.mjs';
import { runFlowA } from './flow-a-mobile-money.mjs';
import { runFlowB } from './flow-b-cash.mjs';
import { runFlowC } from './flow-c-decline-refund.mjs';
import { runFlowD } from './flow-d-cancel-rules.mjs';
import { runFlowE } from './flow-e-referral.mjs';
import { runFlowF } from './flow-f-payout-photo.mjs';
import { runFlowG } from './flow-g-self-delivery.mjs';

async function main() {
  fs.mkdirSync(TRACE_DIR, { recursive: true });
  const browser = await chromium.launch({ headless: true });
  try {
    await runFlowA(browser);
    await runFlowB(browser);
    await runFlowC(browser);
    await runFlowD(browser);
    await runFlowE(browser);
    await runFlowF(browser);
    await runFlowG(browser);
    console.log('ALL 7 E2E FLOWS PASSED');
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error('E2E FAILED:', err);
  process.exit(1);
});
