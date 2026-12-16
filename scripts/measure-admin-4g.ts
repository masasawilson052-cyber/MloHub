/**
 * Measures cold-cache /admin load time under 4G network throttling (median of 3 runs),
 * plus compressed vs raw asset transfer sizes.
 */
import { chromium } from 'playwright';

const STAGING_ADMIN_URL = 'https://mlohub--staging.expo.app/admin';

async function main() {
  const browser = await chromium.launch({ headless: true, channel: 'chrome' }).catch(() => chromium.launch({ headless: true }));
  const timings: number[] = [];
  let lastTransferBytes = 0;
  let lastRawBytes = 0;

  for (let i = 0; i < 3; i++) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();
    const client = await context.newCDPSession(page);
    await client.send('Network.enable');
    await client.send('Network.setCacheDisabled', { cacheDisabled: true });
    await client.send('Network.emulateNetworkConditions', {
      offline: false,
      downloadThroughput: (4 * 1024 * 1024) / 8,
      uploadThroughput: (1.5 * 1024 * 1024) / 8,
      latency: 150,
    });

    let transferBytes = 0;
    let rawBytes = 0;
    client.on('Network.loadingFinished', (ev: { encodedDataLength?: number }) => {
      transferBytes += ev.encodedDataLength || 0;
    });
    page.on('response', async (res) => {
      try {
        const len = Number(res.headers()['content-length'] || 0);
        if (len > 0) rawBytes += len;
      } catch {
        // ignore
      }
    });

    const start = Date.now();
    await page.goto(STAGING_ADMIN_URL, { waitUntil: 'networkidle' });
    timings.push(Date.now() - start);
    lastTransferBytes = transferBytes;
    lastRawBytes = rawBytes;
    await context.close();
  }

  await browser.close();
  const sorted = [...timings].sort((a, b) => a - b);
  console.log(
    `4G cold-cache /admin timings (ms): ${timings.join(', ')} | median=${sorted[1]} ms | transfer=${lastTransferBytes} bytes | content-length=${lastRawBytes} bytes`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
