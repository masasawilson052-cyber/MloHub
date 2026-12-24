import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';

const ROOT = process.cwd();
const OUT_DIR = path.join(ROOT, 'smoke-output');
const args = process.argv.slice(2);

function getArg(flag, fallback = '') {
  const idx = args.indexOf(flag);
  return idx >= 0 && args[idx + 1] ? args[idx + 1] : fallback;
}

const serveDir = getArg('--serve', process.env.SMOKE_SERVE_DIR || '');
const baseUrl = (getArg('--base-url', process.env.SMOKE_BASE_URL || 'http://127.0.0.1:4173')).replace(/\/+$/, '');
const supabaseUrl = (process.env.SMOKE_SUPABASE_URL || process.env.EXPO_PUBLIC_SUPABASE_URL || '').replace(/\/+$/, '');
const supabaseAnonKey = process.env.SMOKE_SUPABASE_ANON_KEY || process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || '';

async function resolveFirstRestaurantId() {
  if (process.env.SMOKE_RESTAURANT_ID) return process.env.SMOKE_RESTAURANT_ID;
  if (supabaseUrl && supabaseAnonKey && !supabaseUrl.includes('127.0.0.1')) {
    try {
      const res = await fetch(
        `${supabaseUrl}/rest/v1/restaurants?select=id&is_active=eq.true&is_published=eq.true&order=created_at.asc&limit=1`,
        { headers: { apikey: supabaseAnonKey, Authorization: `Bearer ${supabaseAnonKey}` } }
      );
      if (res.ok) {
        const rows = await res.json();
        if (Array.isArray(rows) && rows[0]?.id) return String(rows[0].id);
      }
    } catch {
      // fall through
    }
  }
  return 'rest_e2e_main';
}

function slugRoute(route) {
  return route === '/' ? 'home' : route.replace(/^\//, '').replace(/[^a-zA-Z0-9_-]+/g, '_');
}

async function waitForServer(url, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(url);
      if (r.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Timed out waiting for server at ${url}`);
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  let serverProc = null;

  if (serveDir) {
    const port = new URL(baseUrl).port || '4173';
    serverProc = spawn(process.execPath, [path.join(ROOT, 'scripts', 'serve-dist.mjs'), serveDir], {
      env: { ...process.env, LHCI_PORT: port },
      stdio: 'ignore',
    });
    await waitForServer(`${baseUrl}/`);
  }

  const restaurantId = await resolveFirstRestaurantId();
  const routes = [
    '/',
    '/explore',
    '/explore?q=pilau',
    '/orders',
    '/profile',
    '/favourites',
    '/notifications',
    '/notifications/settings',
    `/restaurant/${restaurantId}`,
    '/cart',
    '/checkout',
    '/auth',
    '/auth/phone',
    '/profile/addresses',
    '/profile/payment-numbers',
    '/legal/terms',
  ];
  const widths = [390, 1280];
  const results = [];

  const browser = await chromium.launch({
    headless: true,
    args: process.platform === 'linux' && process.env.CI ? ['--no-sandbox', '--disable-dev-shm-usage'] : [],
  });

  try {
    for (const width of widths) {
      const height = width === 390 ? 844 : 800;
      const context = await browser.newContext({ viewport: { width, height } });
      await context.addInitScript(() => {
        try {
          window.localStorage.setItem('@mlohub_language', 'en');
          window.localStorage.setItem('@mlohub_onboarding_completed', 'true');
        } catch {}
      });

      for (const route of routes) {
        const page = await context.newPage();
        const consoleErrors = [];
        const pageErrors = [];

        page.on('console', (msg) => {
          const text = msg.text();
          if (msg.type() === 'error') consoleErrors.push(text);
          if (text.includes('must be used within') || text.includes('Each child in a list should have a unique') || text.includes('unique "key" prop')) {
            consoleErrors.push(text);
          }
        });
        page.on('pageerror', (err) => {
          pageErrors.push(String(err?.message || err));
        });

        let status = 'PASS';
        const reasons = [];
        let fontFamily = '';

        for (let attempt = 1; attempt <= 2; attempt += 1) {
          reasons.length = 0;
          try {
            await page.goto(`${baseUrl}${route}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
            await page.waitForTimeout(2000);
            await page.evaluate(() => document.fonts?.ready).catch(() => {});

            const snap = await page.evaluate(() => {
              const bodyText = (document.body?.innerText || '').trim();
              const hasOverflow = document.documentElement.scrollWidth > window.innerWidth + 1;
              const imgs = Array.from(document.querySelectorAll('img'));
              const brokenImgs = imgs.filter((img) => img.complete && img.naturalWidth === 0).length;

              const isValidTextEl = (el) => {
                const txt = (el.innerText || '').trim();
                if (!txt || txt.length < 2) return false;
                const ff = (getComputedStyle(el).fontFamily || '').toLowerCase();
                if (ff.includes('ionicons') || ff.includes('material') || ff.includes('fontawesome')) return false;
                return true;
              };
              let headingEl = Array.from(document.querySelectorAll('h1, h2, [role="heading"]')).find(isValidTextEl);
              if (!headingEl) {
                const candidates = Array.from(document.querySelectorAll('div, span, p, a, button')).filter((el) => {
                  if (el.children.length > 0 || !isValidTextEl(el)) return false;
                  const fs = parseFloat(getComputedStyle(el).fontSize || '0');
                  return fs >= 16;
                });
                headingEl = candidates[0] || document.body;
              }
              const computedFont = headingEl ? getComputedStyle(headingEl).fontFamily : '';

              return {
                bodyText,
                hasOverflow,
                imgTotal: imgs.length,
                brokenImgs,
                computedFont,
              };
            });

            fontFamily = snap.computedFont || '';

            if (
              /This page didn't load|Something went wrong on this page|Ukurasa huu haukufunguka|Kuna tatizo kwenye ukurasa huu/i.test(snap.bodyText) ||
              /\bMH-[A-Z0-9]{4}\b/.test(snap.bodyText)
            ) {
              reasons.push('error boundary / MH- support code rendered');
            }
            if (pageErrors.length > 0) {
              reasons.push(`pageerror: ${pageErrors[0].slice(0, 120)}`);
            }
            const fatalConsole = consoleErrors.find((e) => e.includes('must be used within') || e.includes('unique') || e.includes('Uncaught'));
            if (fatalConsole) {
              reasons.push(`console: ${fatalConsole.slice(0, 120)}`);
            }
            const placeholderMatch = snap.bodyText.match(/\{\{?[A-Za-z0-9_.]+\}?\}/);
            if (placeholderMatch) {
              reasons.push(`raw placeholder: ${placeholderMatch[0]}`);
            }
            if (!fontFamily.toLowerCase().includes('plus jakarta')) {
              reasons.push(`missing Plus Jakarta font (${fontFamily})`);
            }
            if (snap.imgTotal > 0 && snap.brokenImgs / snap.imgTotal > 0.2) {
              reasons.push(`broken images ${snap.brokenImgs}/${snap.imgTotal}`);
            }
            if (width === 390 && snap.hasOverflow) {
              reasons.push('horizontal overflow at 390px');
            }
            break;
          } catch (err) {
            const msg = String(err?.message || err);
            const isNavTimeout = /timeout|net::|navigation/i.test(msg);
            if (isNavTimeout && attempt === 1) {
              continue;
            }
            reasons.push(`navigation error: ${msg.slice(0, 120)}`);
            break;
          }
        }

        if (reasons.length > 0) status = 'FAIL';
        const shotName = `${slugRoute(route)}-${width}.png`;
        await page.screenshot({ path: path.join(OUT_DIR, shotName) }).catch(() => {});
        await page.close();

        results.push({ route, width, status, fontFamily, reason: reasons.join('; ') || 'OK' });
        console.log(`  [${status}] ${route} (${width}px) — ${reasons.join('; ') || 'OK'}`);
      }
      await context.close();
    }
  } finally {
    await browser.close();
    if (serverProc) {
      serverProc.kill();
    }
  }

  const lines = [
    '# Route Smoke Summary',
    '',
    `Base URL: \`${baseUrl}\` · Restaurant ID: \`${restaurantId}\``,
    '',
    '| Route | Width | Status | Font | Reason |',
    '|---|---|---|---|---|',
    ...results.map((r) => `| \`${r.route}\` | ${r.width} | **${r.status}** | \`${(r.fontFamily || '').slice(0, 48)}\` | ${r.reason} |`),
    '',
  ];
  fs.writeFileSync(path.join(OUT_DIR, 'summary.md'), lines.join('\n'), 'utf8');

  const failCount = results.filter((r) => r.status === 'FAIL').length;
  console.log(`\nSmoke summary: ${results.length - failCount}/${results.length} passed, ${failCount} failed.`);
  if (failCount > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
