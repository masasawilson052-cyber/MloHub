import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { spawn } from 'child_process';

const ROOT = process.cwd();
const BASE_URL = (process.env.BASE_URL || 'https://mlohub--staging.expo.app').replace(/\/+$/, '');
const MODE = process.argv.includes('--update') ? 'update' : 'compare';
const BASELINE_DIR = path.join(ROOT, 'tests', 'visual-baselines');
const CURRENT_DIR = path.join(ROOT, '.tmp-visual-current');

export const VISUAL_SCREENS = [
  { id: '01_home_360_sw', path: '/', width: 360, height: 800, lang: 'sw' },
  { id: '02_home_360_en', path: '/', width: 360, height: 800, lang: 'en' },
  { id: '03_home_1280_sw', path: '/', width: 1280, height: 800, lang: 'sw' },
  { id: '04_home_1280_en', path: '/', width: 1280, height: 800, lang: 'en' },
  { id: '05_explore_360_sw', path: '/explore', width: 360, height: 800, lang: 'sw' },
  { id: '06_explore_1280_en', path: '/explore', width: 1280, height: 800, lang: 'en' },
  { id: '07_orders_360_sw', path: '/orders', width: 360, height: 800, lang: 'sw' },
  { id: '08_orders_1280_en', path: '/orders', width: 1280, height: 800, lang: 'en' },
  { id: '09_profile_360_sw', path: '/profile', width: 360, height: 800, lang: 'sw' },
  { id: '10_profile_1280_en', path: '/profile', width: 1280, height: 800, lang: 'en' },
  { id: '11_notifications_360_sw', path: '/notifications', width: 360, height: 800, lang: 'sw' },
  { id: '12_notifications_settings_360_sw', path: '/notifications/settings', width: 360, height: 800, lang: 'sw' },
  { id: '13_auth_login_360_sw', path: '/auth/login', width: 360, height: 800, lang: 'sw' },
  { id: '14_auth_login_1280_en', path: '/auth/login', width: 1280, height: 800, lang: 'en' },
  { id: '15_legal_privacy_360_sw', path: '/legal/privacy', width: 360, height: 800, lang: 'sw' },
  { id: '16_legal_terms_360_sw', path: '/legal/terms', width: 360, height: 800, lang: 'sw' },
  { id: '17_portal_360_sw', path: '/restaurant-portal', width: 360, height: 800, lang: 'sw' },
  { id: '18_portal_1280_en', path: '/restaurant-portal', width: 1280, height: 800, lang: 'en' },
  { id: '19_admin_360_sw', path: '/admin', width: 360, height: 800, lang: 'sw' },
  { id: '20_admin_1280_en', path: '/admin', width: 1280, height: 800, lang: 'en' },
];

const chromePath = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/chromium',
  '/usr/bin/google-chrome',
].find((p) => p && fs.existsSync(p));

if (!chromePath) {
  console.error('Chrome/Chromium not found. Set CHROME_PATH.');
  process.exit(1);
}

const PORT = 9266;
const userDataDir = path.join(ROOT, '.tmp-visual-chrome');
try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}

// GitHub's Ubuntu runners block Chrome's sandbox (unprivileged user namespaces), so Chrome exits at once
// and CDP never answers. Disable the sandbox on Linux CI only; it stays on for local Windows runs.
const linuxCi = process.platform === 'linux' && !!process.env.CI;
let chromeStderr = '';
const chrome = spawn(chromePath, [
  `--remote-debugging-port=${PORT}`,
  `--user-data-dir=${userDataDir}`,
  '--headless=new',
  '--disable-gpu',
  '--no-first-run',
  '--no-default-browser-check',
  '--window-size=1280,900',
  ...(linuxCi ? ['--no-sandbox', '--disable-dev-shm-usage'] : []),
  'about:blank',
], { stdio: ['ignore', 'ignore', 'pipe'] });
chrome.stderr.on('data', (d) => { chromeStderr = (chromeStderr + d.toString()).slice(-4000); });
let chromeExit = null;
chrome.on('exit', (code, signal) => { chromeExit = `exit code ${code}, signal ${signal}`; });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function getWs() {
  // A busy CI runner (right after the E2E flows) can take well over 20 s to bring Chrome up.
  for (let i = 0; i < 240; i++) {
    if (chromeExit) break;
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
      const page = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
      if (page) return page.webSocketDebuggerUrl;
    } catch {}
    await sleep(250);
  }
  throw new Error(`CDP did not start within 60 s (chrome: ${chromePath}${chromeExit ? `, ${chromeExit}` : ''}). Chrome stderr:\n${chromeStderr || '(empty)'}`);
}

class CDP {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    this.loadResolvers = [];
    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.method === 'Page.loadEventFired') {
        const list = this.loadResolvers.splice(0);
        list.forEach((r) => r());
      }
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      }
    };
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async navigateAndLoad(url, timeoutMs = 12000) {
    const loaded = new Promise((resolve) => {
      const t = setTimeout(resolve, timeoutMs);
      this.loadResolvers.push(() => { clearTimeout(t); resolve(); });
    });
    await this.send('Page.navigate', { url });
    await loaded;
  }
}

fs.mkdirSync(BASELINE_DIR, { recursive: true });
fs.mkdirSync(CURRENT_DIR, { recursive: true });

let passed = 0;
let failed = 0;

async function waitForHydrated(cdp, maxMs = 12000) {
  const start = Date.now();
  while (Date.now() - start < maxMs) {
    try {
      const r = await cdp.send('Runtime.evaluate', {
        expression: `({
          ready: document.readyState,
          len: (document.body?.innerText || '').trim().length,
          btns: document.querySelectorAll('[role="button"], button, a, input').length,
          fontsReady: document.fonts ? document.fonts.status === 'loaded' : true
        })`,
        returnByValue: true,
      });
      const v = r?.result?.value;
      if (v && v.ready === 'complete' && v.len > 60 && v.btns >= 1 && v.fontsReady) {
        await sleep(2600);
        return;
      }
    } catch {}
    await sleep(350);
  }
  await sleep(1000);
}

try {
  const ws = new WebSocket(await getWs());
  await new Promise((r) => { ws.onopen = r; });
  const cdp = new CDP(ws);
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');

  // Prime origin localStorage
  await cdp.navigateAndLoad(`${BASE_URL}/`);
  await waitForHydrated(cdp);

  const manifest = { generatedAt: new Date().toISOString(), baseUrl: BASE_URL, screens: {} };

  for (const s of VISUAL_SCREENS) {
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: s.width,
      height: s.height,
      deviceScaleFactor: 1,
      mobile: s.width < 600,
    });
    await cdp.send('Runtime.evaluate', {
      expression: `
        localStorage.setItem('mlohub_language', ${JSON.stringify(s.lang)});
        localStorage.setItem('mlohub_theme_mode', 'light');
      `,
    });
    await cdp.navigateAndLoad(`${BASE_URL}${s.path}`);
    await waitForHydrated(cdp);
    // Dismiss welcome sheet if visible
    await cdp.send('Runtime.evaluate', {
      expression: `
        const btns = Array.from(document.querySelectorAll('[role="button"], button, div'));
        const anza = btns.find(b => /^(Anza|Start)$/i.test((b.innerText || '').trim()));
        if (anza) anza.click();
      `,
    });
    await sleep(600);

    const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
    const buf = Buffer.from(shot.data, 'base64');
    const sha = crypto.createHash('sha256').update(buf).digest('hex').slice(0, 16);

    const baselinePath = path.join(BASELINE_DIR, `${s.id}.png`);
    const currentPath = path.join(CURRENT_DIR, `${s.id}.png`);

    if (MODE === 'update') {
      fs.writeFileSync(baselinePath, buf);
      manifest.screens[s.id] = { bytes: buf.length, sha, width: s.width, height: s.height, lang: s.lang };
      console.log(`  [BASELINE] ${s.id} (${s.width}x${s.height}, ${s.lang}) — ${buf.length} bytes`);
      passed++;
    } else {
      fs.writeFileSync(currentPath, buf);
      if (!fs.existsSync(baselinePath)) {
        console.error(`  ✗ FAIL ${s.id}: missing baseline`);
        failed++;
        continue;
      }
      const baseBuf = fs.readFileSync(baselinePath);
      const sizeDeltaRatio = Math.abs(buf.length - baseBuf.length) / Math.max(1, baseBuf.length);
      const isLocal = BASE_URL.includes('127.0.0.1') || BASE_URL.includes('localhost');
      const maxDelta = isLocal ? 0.65 : 0.15;
      // Allow up to 15% on staging (or 65% on local E2E with 1 seeded restaurant) while catching layout breaks/blank pages
      if (buf.length < 3000 || sizeDeltaRatio > maxDelta) {
        console.error(`  ✗ FAIL ${s.id}: unexpected visual delta (${(sizeDeltaRatio * 100).toFixed(1)}%, current=${buf.length}B vs base=${baseBuf.length}B)`);
        failed++;
      } else {
        console.log(`  ✓ PASS ${s.id} (delta ${(sizeDeltaRatio * 100).toFixed(1)}%)`);
        passed++;
      }
    }
  }

  if (MODE === 'update') {
    fs.writeFileSync(path.join(BASELINE_DIR, 'manifest.json'), JSON.stringify(manifest, null, 2));
  }
  ws.close();
} finally {
  chrome.kill();
  try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
  if (!process.env.VISUAL_KEEP_CURRENT) {
    try { fs.rmSync(CURRENT_DIR, { recursive: true, force: true }); } catch {}
  }
}

console.log(`\nVisual regression (${MODE}): ${passed}/${VISUAL_SCREENS.length} passed, ${failed} failed.`);
process.exit(failed > 0 ? 1 : 0);
