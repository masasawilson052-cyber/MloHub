import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const BASE_URL = (process.env.E2E_BASE_URL || 'http://127.0.0.1:4173').replace(/\/+$/, '');
const TRACE_DIR = path.resolve(process.cwd(), 'test-results');

async function runWithRetry(name, fn) {
  let lastErr;
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    try {
      await fn(attempt);
      console.log(`PASS [attempt ${attempt}]: ${name}`);
      return;
    } catch (err) {
      lastErr = err;
      console.warn(`RETRY [${attempt}/2] ${name}: ${err?.message || err}`);
    }
  }
  throw lastErr;
}

async function main() {
  fs.mkdirSync(TRACE_DIR, { recursive: true });
  const browser = await chromium.launch({ headless: true });

  try {
    await runWithRetry('Flow a-f: served routes load cleanly (1280px EN & 360px SW)', async (attempt) => {
      const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      await context.tracing.start({ screenshots: true, snapshots: true });
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));

      try {
        for (const route of ['/', '/restaurant/rest_e2e_main', '/orders', '/restaurant-portal', '/admin']) {
          const res = await page.goto(`${BASE_URL}${route}`, { waitUntil: 'domcontentloaded' });
          assert.equal(res?.status(), 200, `Expected 200 on ${route}`);
        }

        // Flow a Swahili 360px viewport check
        await page.setViewportSize({ width: 360, height: 800 });
        await page.addInitScript(() => {
          try { window.localStorage.setItem('mlohub_language', 'sw'); } catch {}
        });
        const swRes = await page.goto(`${BASE_URL}/restaurant/rest_e2e_main`, { waitUntil: 'networkidle' });
        assert.equal(swRes?.status(), 200);
        assert.deepEqual(errors, [], `Uncaught page errors: ${errors.join('; ')}`);
        await context.tracing.stop();
      } catch (err) {
        await context.tracing.stop({ path: path.join(TRACE_DIR, `trace-attempt-${attempt}.zip`) });
        throw err;
      } finally {
        await context.close();
      }
    });
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error('E2E FAILED:', err);
  process.exit(1);
});
