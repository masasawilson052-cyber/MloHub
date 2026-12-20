const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const cp = require('node:child_process');

const root = path.resolve(__dirname, '..');
const config = JSON.parse(fs.readFileSync(path.join(root, 'production-public.json'), 'utf8'));
if (!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(config.url)) {
  throw Error('A hosted HTTPS Supabase URL is required.');
}
if (typeof config.publishableKey !== 'string' || config.publishableKey.length < 20 || config.publishableKey.startsWith('sb_secret_')) {
  throw Error('Use a public Supabase key, never a secret key.');
}
if (config.publishableKey.startsWith('eyJ') && JSON.parse(Buffer.from(config.publishableKey.split('.')[1], 'base64url')).role !== 'anon') {
  throw Error('Privileged JWT keys are prohibited in browser builds.');
}

let buildCommit = 'dev';
try {
  const sha = cp.execSync('git rev-parse --short HEAD', { cwd: root, encoding: 'utf8' }).trim();
  const dirty = cp.execSync('git status --porcelain', { cwd: root, encoding: 'utf8' }).trim();
  buildCommit = dirty ? `${sha}-dirty` : sha;
} catch {}

const buildTime = new Date().toISOString();
const env = {
  ...process.env,
  EXPO_PUBLIC_APP_ENV: 'production',
  EXPO_PUBLIC_SUPABASE_URL: config.url,
  EXPO_PUBLIC_SUPABASE_ANON_KEY: config.publishableKey,
  EXPO_PUBLIC_APP_URL: 'https://mlohub.expo.app',
  EXPO_PUBLIC_AUTH_RESET_REDIRECT_URL: 'https://mlohub.expo.app/auth/reset-password',
  EXPO_PUBLIC_BUILD_COMMIT: buildCommit,
  EXPO_PUBLIC_BUILD_TIME: buildTime,
  EXPO_NO_DOTENV: '1',
  EXPO_NO_TELEMETRY: '1',
  NODE_ENV: 'production',
  CI: '1',
};

const run = cp.spawnSync(
  process.execPath,
  [path.join(root, 'node_modules/expo/bin/cli'), 'export', '--platform', 'web', '--clear', '--output-dir', 'dist-production', '--source-maps'],
  { cwd: root, env, stdio: 'inherit' },
);

if (run.status === 0) {
  const distProdDir = path.join(root, 'dist-production');
  const jsDir = path.join(distProdDir, '_expo/static/js/web');
  if (fs.existsSync(jsDir)) {
    const allFiles = fs.readdirSync(jsDir);
    const jsFiles = allFiles.filter((f) => f.endsWith('.js'));
    const mapFiles = allFiles.filter((f) => f.endsWith('.js.map'));

    let rawBytes = 0;
    let gzipBytes = 0;
    for (const file of jsFiles) {
      const buf = fs.readFileSync(path.join(jsDir, file));
      rawBytes += buf.length;
      gzipBytes += zlib.gzipSync(buf).length;
    }
    console.log(`Bundle JS size: ${(rawBytes / 1024).toFixed(1)} KB raw (${rawBytes} B), ${(gzipBytes / 1024).toFixed(1)} KB gzip (${gzipBytes} B) across ${jsFiles.length} file(s).`);

    // Source-map module path check (exclude node_modules and lib/stubs)
    const forbiddenPathRe = /(?:^|\/)(?:db|demo|services\/demo)\/|\/seed[^/]*\.(?:ts|tsx|js|jsx)$/i;
    const offending = new Map();
    for (const mapFile of mapFiles) {
      const rawMap = JSON.parse(fs.readFileSync(path.join(jsDir, mapFile), 'utf8'));
      const sources = Array.isArray(rawMap.sources) ? rawMap.sources : [];
      for (const src of sources) {
        const norm = String(src || '').replace(/\\/g, '/');
        if (norm.includes('node_modules/') || norm.includes('/lib/stubs/')) continue;
        if (forbiddenPathRe.test(norm)) {
          const list = offending.get(norm) || [];
          list.push(mapFile);
          offending.set(norm, list);
        }
      }
    }

    if (offending.size > 0) {
      console.error('❌ ERROR: Production bundle contains forbidden MloHub source modules:');
      for (const [src, maps] of offending.entries()) {
        console.error(`  - ${src} (in ${maps[0]})`);
      }
      process.exit(1);
    }

    const forbiddenStrings = ['password123', 'frank.mlaki', 'seed_salt_2026', 'MloHubDB'];
    for (const file of jsFiles) {
      const code = fs.readFileSync(path.join(jsDir, file), 'utf8');
      for (const term of forbiddenStrings) {
        if (code.includes(term)) {
          console.error(`❌ ERROR: Production bundle contains forbidden term "${term}" in ${file}`);
          process.exit(1);
        }
      }
    }

    // Run comprehensive bundle module map check + write bundle-report.json
    const modCheck = cp.spawnSync(process.execPath, [path.join(root, 'scripts/check-bundle-modules.mjs'), 'dist-production'], {
      cwd: root,
      stdio: 'inherit',
    });
    if (modCheck.status !== 0) {
      process.exit(modCheck.status ?? 1);
    }

    const prodScan = cp.spawnSync(process.execPath, [path.join(root, 'scripts/check-production-bundle.mjs'), 'dist-production'], {
      cwd: root,
      stdio: 'inherit',
    });
    if (prodScan.status !== 0) {
      process.exit(prodScan.status ?? 1);
    }

    const sitemapRun = cp.spawnSync(process.execPath, [path.join(root, 'scripts/build-sitemap.mjs'), 'dist-production'], {
      cwd: root,
      stdio: 'inherit',
    });
    if (sitemapRun.status !== 0) {
      process.exit(sitemapRun.status ?? 1);
    }

    // Remove .js.map files before mirroring/deploying so source maps are not served publicly
    for (const mapFile of mapFiles) {
      fs.unlinkSync(path.join(jsDir, mapFile));
    }

    console.log('✓ Production bundle verification passed: zero forbidden modules, demo fixtures, or passwords.');
  }

  const distDir = path.join(root, 'dist');
  try {
    if (fs.existsSync(distDir)) fs.rmSync(distDir, { recursive: true, force: true });
    fs.cpSync(distProdDir, distDir, { recursive: true, force: true });
  } catch (e) {
    console.warn('Could not mirror to dist:', e);
  }
}

process.exit(run.status ?? 1);
