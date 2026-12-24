import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const distDir = path.resolve(process.cwd(), process.argv[2] || 'dist-production');
const port = Number(process.env.LHCI_PORT || 4173);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.webmanifest': 'application/manifest+json',
};

const server = http.createServer((req, res) => {
  const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
  const safePath = path.normalize(urlPath).replace(/^(\.\.[/\\])+/, '');
  let filePath = path.join(distDir, safePath);

  if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
    const idx = path.join(filePath, 'index.html');
    if (fs.existsSync(idx)) {
      filePath = idx;
    } else if (fs.existsSync(`${filePath}.html`)) {
      filePath = `${filePath}.html`;
    }
  } else if (!fs.existsSync(filePath) && fs.existsSync(`${filePath}.html`)) {
    filePath = `${filePath}.html`;
  }

  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    // Match Expo static dynamic routes like /restaurant/[id].html, /o/[number].html, /pay/[orderId].html
    const normPath = safePath.replace(/\\/g, '/');
    if (normPath.startsWith('/restaurant/')) {
      const dyn = path.join(distDir, 'restaurant', '[id].html');
      if (fs.existsSync(dyn)) filePath = dyn;
    } else if (normPath.startsWith('/o/')) {
      const dyn = path.join(distDir, 'o', '[number].html');
      if (fs.existsSync(dyn)) filePath = dyn;
    } else if (normPath.startsWith('/pay/')) {
      const dyn = path.join(distDir, 'pay', '[orderId].html');
      if (fs.existsSync(dyn)) filePath = dyn;
    }
    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      filePath = path.join(distDir, 'index.html');
    }
  }

  const ext = path.extname(filePath).toLowerCase();
  const compressible = ['.html', '.js', '.css', '.json', '.svg', '.webmanifest'].includes(ext);
  const acceptGzip = String(req.headers['accept-encoding'] || '').includes('gzip');
  const headers = {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Cache-Control': urlPath.startsWith('/_expo/static/') ? 'public, max-age=31536000, immutable' : 'no-cache',
  };
  if (compressible && acceptGzip) {
    headers['Content-Encoding'] = 'gzip';
    headers['Vary'] = 'Accept-Encoding';
    res.writeHead(200, headers);
    fs.createReadStream(filePath).pipe(zlib.createGzip()).pipe(res);
  } else {
    res.writeHead(200, headers);
    fs.createReadStream(filePath).pipe(res);
  }
});

server.listen(port, '127.0.0.1', () => {
  console.log(`Serving ${distDir} at http://127.0.0.1:${port}`);
});
