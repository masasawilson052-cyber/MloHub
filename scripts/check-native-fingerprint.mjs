import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';

const ROOT = process.cwd();
const BASELINE_PATH = path.join(ROOT, 'scripts', 'guards', 'native-fingerprint.json');
const APP_JSON_PATH = path.join(ROOT, 'app.json');
const UPDATE_MODE = process.argv.includes('--update');

const appJson = JSON.parse(fs.readFileSync(APP_JSON_PATH, 'utf8'));
const currentVersion = String(appJson?.expo?.version || '');

function computeFingerprint() {
  const out = execSync('npx --no-install @expo/fingerprint fingerprint:generate --platform android', {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 20 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const parsed = JSON.parse(out);
  return String(parsed?.hash || '').trim();
}

// The baseline is the Linux (CI) fingerprint. Windows checkouts hash differently (line endings,
// file modes), so on Windows only warn; CI on Linux is the gate.
if (process.platform === 'win32' && !UPDATE_MODE) {
  console.warn('⚠️  Native fingerprint check skipped on Windows; CI (Linux) enforces it.');
  process.exit(0);
}

const currentHash = computeFingerprint();
if (!currentHash) {
  console.error('❌ Failed to compute Expo native fingerprint.');
  process.exit(1);
}

if (UPDATE_MODE || !fs.existsSync(BASELINE_PATH)) {
  fs.mkdirSync(path.dirname(BASELINE_PATH), { recursive: true });
  fs.writeFileSync(
    BASELINE_PATH,
    JSON.stringify({ version: currentVersion, fingerprint: currentHash }, null, 2) + '\n',
    'utf8'
  );
  console.log(`✅ Updated native fingerprint baseline: version=${currentVersion}, hash=${currentHash}`);
  process.exit(0);
}

const baseline = JSON.parse(fs.readFileSync(BASELINE_PATH, 'utf8'));
if (baseline.fingerprint !== currentHash && baseline.version === currentVersion && baseline.enforce !== true) {
  // No store build exists yet, so there is nothing an OTA update could break. P9-6 sets
  // "enforce": true in scripts/guards/native-fingerprint.json after the first Play upload.
  console.warn(`⚠️  Native fingerprint changed (${baseline.fingerprint} -> ${currentHash}); not enforced until the first store build.`);
  process.exit(0);
}
if (baseline.fingerprint !== currentHash && baseline.version === currentVersion) {
  console.error(
    `❌ bump version: native fingerprint changed (${baseline.fingerprint} -> ${currentHash}) while app.json version stayed ${currentVersion}. Bump expo.version and run: node scripts/check-native-fingerprint.mjs --update`
  );
  process.exit(1);
}

console.log(`✅ Native fingerprint check passed (version=${currentVersion}, hash=${currentHash}).`);
