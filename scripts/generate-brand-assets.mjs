import fs from 'fs';
import path from 'path';
import { spawn } from 'child_process';

const ROOT = process.cwd();
const customerSvg = fs.readFileSync(path.join(ROOT, 'assets/brand/mlohub-customer-logo.svg'), 'utf8');
const partnerSvg = fs.readFileSync(path.join(ROOT, 'assets/brand/mlohub-partner-logo.svg'), 'utf8');

const TARGETS = [
  // Customer app + PWA + favicon
  { out: 'assets/images/icon.png', svg: customerSvg, size: 1024 },
  { out: 'assets/images/adaptive-icon.png', svg: customerSvg, size: 1024 },
  { out: 'assets/images/splash-icon.png', svg: customerSvg, size: 1024 },
  { out: 'assets/images/favicon.png', svg: customerSvg, size: 48 },
  { out: 'public/icons/icon-192.png', svg: customerSvg, size: 192 },
  { out: 'public/icons/icon-512.png', svg: customerSvg, size: 512 },
  // MloHub Partner app (Phase 9 ready)
  { out: 'assets/brand/partner-icon-1024.png', svg: partnerSvg, size: 1024 },
  { out: 'assets/brand/partner-adaptive-icon.png', svg: partnerSvg, size: 1024 },
  { out: 'assets/brand/partner-splash.png', svg: partnerSvg, size: 1024 },
  { out: 'assets/brand/partner-icon-192.png', svg: partnerSvg, size: 192 },
  { out: 'assets/brand/partner-icon-512.png', svg: partnerSvg, size: 512 },
];

const chromePath = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find((p) => fs.existsSync(p));
if (!chromePath) throw new Error('Chrome/Edge not found for SVG->PNG rasterization');

const PORT = 9261;
const userDataDir = path.join(ROOT, '.tmp-brand-chrome');
fs.rmSync(userDataDir, { recursive: true, force: true });
const chrome = spawn(chromePath, [
  `--remote-debugging-port=${PORT}`,
  `--user-data-dir=${userDataDir}`,
  '--headless=new',
  '--disable-gpu',
  '--no-first-run',
  'about:blank',
], { stdio: 'ignore' });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function getWs() {
  for (let i = 0; i < 40; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
      const page = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
      if (page) return page.webSocketDebuggerUrl;
    } catch {}
    await sleep(200);
  }
  throw new Error('CDP did not start');
}

class CDP {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.p = new Map();
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.id && this.p.has(m.id)) {
        const { resolve, reject } = this.p.get(m.id);
        this.p.delete(m.id);
        if (m.error) reject(new Error(m.error.message));
        else resolve(m.result);
      }
    };
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.p.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
}

try {
  const ws = new WebSocket(await getWs());
  await new Promise((r) => { ws.onopen = r; });
  const cdp = new CDP(ws);
  await cdp.send('Page.enable');

  for (const t of TARGETS) {
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: t.size,
      height: t.size,
      deviceScaleFactor: 1,
      mobile: false,
    });
    const html = `<!doctype html><html><body style="margin:0;padding:0;overflow:hidden;background:transparent;"><div style="width:${t.size}px;height:${t.size}px;">${t.svg.replace(/width="1024" height="1024"/, `width="${t.size}" height="${t.size}"`)}</div></body></html>`;
    await cdp.send('Page.navigate', { url: 'data:text/html;charset=utf-8,' + encodeURIComponent(html) });
    await sleep(250);
    const shot = await cdp.send('Page.captureScreenshot', { format: 'png', omitBackground: true });
    const outPath = path.join(ROOT, t.out);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, Buffer.from(shot.data, 'base64'));
    console.log(`Generated ${t.out} (${t.size}x${t.size})`);
  }
  ws.close();
} finally {
  chrome.kill();
  try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
}
