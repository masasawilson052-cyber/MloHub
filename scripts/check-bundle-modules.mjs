import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawnSync } from 'node:child_process';

const FORBIDDEN_PREFIXES = [
  'demo/',
  'services/demo/',
  'db/',
  'tests/',
  '__tests__/',
  'scripts/',
  'tools/',
  'context/auth/demoFallbacks',
  'context/db/demoDbAdapter',
];

const args = process.argv.slice(2);
const positional = args.filter((a) => !a.startsWith('--'));
const distDirName = positional[0] || 'dist-production';
const shouldExport = args.includes('--export');
const allowDemo = args.includes('--allow-demo');
const root = process.cwd();
const distDir = path.resolve(root, distDirName);
const jsDir = path.join(distDir, '_expo', 'static', 'js', 'web');

if (shouldExport || !fs.existsSync(jsDir)) {
  const cli = path.join(root, 'node_modules/expo/bin/cli');
  const res = spawnSync(
    process.execPath,
    [cli, 'export', '--platform', 'web', '--clear', '--output-dir', distDirName, '--source-maps'],
    { cwd: root, stdio: 'inherit' }
  );
  if (res.status !== 0) {
    process.exit(res.status ?? 1);
  }
}

if (!fs.existsSync(jsDir)) {
  console.error(`❌ Missing bundle directory: ${jsDir}`);
  process.exit(1);
}

const files = fs.readdirSync(jsDir);
const jsFiles = files.filter((f) => f.endsWith('.js'));
const mapFiles = files.filter((f) => f.endsWith('.js.map'));

if (mapFiles.length === 0) {
  console.error(`❌ No .js.map source map files found in ${jsDir}. Export with --source-maps.`);
  process.exit(1);
}

let totalRawBytes = 0;
let totalGzipBytes = 0;
let shellChunk = null;

for (const f of jsFiles) {
  const buf = fs.readFileSync(path.join(jsDir, f));
  const gz = zlib.gzipSync(buf).length;
  totalRawBytes += buf.length;
  totalGzipBytes += gz;
  if (f.startsWith('entry-')) {
    shellChunk = { file: f, rawBytes: buf.length, gzipBytes: gz };
  }
}

const rootNorm = root.replace(/\\/g, '/').replace(/\/$/, '') + '/';

function normalizeSourcePath(src) {
  let s = String(src || '').replace(/\\/g, '/');
  if (s.startsWith('webpack://')) s = s.replace(/^webpack:\/\/[^/]*\//, '');
  const idx = s.toLowerCase().indexOf(rootNorm.toLowerCase());
  if (idx !== -1) {
    s = s.slice(idx + rootNorm.length);
  }
  s = s.replace(/^(\.\.\/)+/, '').replace(/^\.\//, '').replace(/^\/+/, '');
  return s;
}

const moduleBytes = new Map();
const allSources = new Set();

for (const mf of mapFiles) {
  const map = JSON.parse(fs.readFileSync(path.join(jsDir, mf), 'utf8'));
  const sources = Array.isArray(map.sources) ? map.sources : [];
  const contents = Array.isArray(map.sourcesContent) ? map.sourcesContent : [];
  for (let i = 0; i < sources.length; i += 1) {
    const norm = normalizeSourcePath(sources[i]);
    if (!norm || norm.startsWith('http://') || norm.startsWith('https://')) continue;
    allSources.add(norm);
    const content = typeof contents[i] === 'string' ? contents[i] : '';
    const sz = Buffer.byteLength(content, 'utf8');
    const prev = moduleBytes.get(norm) ?? 0;
    if (sz > prev) moduleBytes.set(norm, sz);
  }
}

const sortedSources = Array.from(allSources).sort();
const forbiddenHits = sortedSources.filter((s) =>
  FORBIDDEN_PREFIXES.some((prefix) => s.startsWith(prefix))
);

const largest30Modules = Array.from(moduleBytes.entries())
  .sort((a, b) => b[1] - a[1])
  .slice(0, 30)
  .map(([modulePath, sourceBytes]) => ({ modulePath, sourceBytes }));

const report = {
  distDir: distDirName,
  jsFileCount: jsFiles.length,
  mapFileCount: mapFiles.length,
  totalModules: sortedSources.length,
  totalJsRawBytes: totalRawBytes,
  totalJsGzipBytes: totalGzipBytes,
  shellChunk,
  forbiddenHits,
  largest30Modules,
};

const reportPath = path.join(distDir, 'bundle-report.json');
fs.writeFileSync(reportPath, JSON.stringify(report, null, 2), 'utf8');

console.log(
  `Bundle report (${distDirName}): ${jsFiles.length} JS files, totalGzip=${totalGzipBytes} B, shellGzip=${shellChunk?.gzipBytes ?? 0} B, modules=${sortedSources.length}`
);
console.log(`Wrote ${reportPath}`);

if (forbiddenHits.length > 0) {
  console.log(`Forbidden module paths found (${forbiddenHits.length}):`);
  for (const hit of forbiddenHits.slice(0, 30)) {
    console.log(`  - ${hit}`);
  }
  if (!allowDemo) {
    console.error('❌ Module map check FAILED: forbidden demo/db/test/tools paths shipped in bundle.');
    process.exit(1);
  }
} else {
  console.log('✅ Module map check PASSED: 0 forbidden module paths in bundle.');
}

const entryMaps = mapFiles.filter((f) => f.startsWith('entry-'));
for (const emf of entryMaps) {
  const entryMap = JSON.parse(fs.readFileSync(path.join(jsDir, emf), 'utf8'));
  const entrySources = Array.isArray(entryMap.sources) ? entryMap.sources : [];
  const maplibreInEntry = entrySources.some((s) => String(s).toLowerCase().includes('maplibre-gl'));
  if (maplibreInEntry) {
    console.error(`❌ Entry chunk ${emf} bundles maplibre-gl (must be lazy-loaded on tracking only).`);
    process.exit(1);
  }
}
if (entryMaps.length > 0) {
  console.log('✅ Entry chunk check PASSED: maplibre-gl is excluded from shared entry chunk.');
}
