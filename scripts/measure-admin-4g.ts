/**
 * Measures /admin load time under 4G network throttling (median of 3 runs).
 */
import { chromium } from 'playwright';

const STAGING_ADMIN_URL = 'https://mlohub--staging.expo.app/admin';

async function main() {
  const browser = await chromium.launch({ headless: true });
  const timings: number[] = [];

  for (let i = 0; i < 3; i++) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();
    const client = await context.newCDPSession(page);
    await client.send('Network.emulateNetworkConditions', {
      offline: false,
      downloadThroughput: (4 * 1024 * 1024) / 8,
      uploadThroughput: (1.5 * 1024 * 1024) / 8,
      latency: 150,
    });

    const start = Date.now();
    await page.goto(STAGING_ADMIN_URL, { waitUntil: 'networkidle' });
    timings.push(Date.now() - start);
    await context.close();
  }

  await browser.close();
  timings.sort((a, b) => a - b);
  console.log(`4G /admin load timings (ms): ${timings.join(', ')} | median=${timings[1]} ms`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
