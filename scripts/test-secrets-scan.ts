/**
 * Prompt 39 — Full Secrets & EXPO_PUBLIC_ Leakage Scanner
 * Scans source code AND exported web bundle (if provided) for leaked keys/secrets.
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '..');
const SOURCE_DIRS = ['app', 'components', 'services', 'repositories', 'hooks', 'lib', 'utils', 'constants', 'config'];
const BUNDLE_DIR = process.argv[2] || '';

// Known Supabase local dev demo JWTs are allowed ONLY in local test scripts, never in app source
const SECRET_PATTERNS: { name: string; regex: RegExp }[] = [
  { name: 'Hardcoded OpenAI key', regex: /\bsk-(?:proj-)?[A-Za-z0-9_-]{32,}\b/ },
  { name: 'Hardcoded Anthropic key', regex: /\bsk-ant-[A-Za-z0-9_-]{20,}\b/ },
  { name: 'Hardcoded PEM private key', regex: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/ },
  { name: 'Hardcoded Supabase service_role JWT', regex: /eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9\.[A-Za-z0-9_-]*InNlcnZpY2Vfcm9sZSI[A-Za-z0-9_-]*\.[A-Za-z0-9_-]+/ },
  { name: 'Secret in EXPO_PUBLIC_ variable', regex: /EXPO_PUBLIC_[A-Z0-9_]*(?:SECRET|PRIVATE|SERVICE_ROLE|OPENAI_KEY|GEMINI_KEY|SELCOM_KEY|PASSWORD)/ },
  { name: 'Hardcoded Selcom API secret', regex: /SELCOM_API_SECRET\s*[:=]\s*['"][A-Za-z0-9+/=_-]{12,}['"]/ },
  { name: 'Hardcoded VAPID private key', regex: /VAPID_PRIVATE_KEY\s*[:=]\s*['"][A-Za-z0-9_-]{30,}['"]/ },
];

function walkFiles(dir: string, exts: string[]): string[] {
  if (!fs.existsSync(dir)) return [];
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === '.git') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full, exts));
    } else if (exts.some((e) => entry.name.endsWith(e))) {
      results.push(full);
    }
  }
  return results;
}

const LOCAL_DEMO_SERVICE_JWT =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImV4cCI6MTk4MzgxMjk5Nn0.EGIM96RAZx35lJzdJsyH-qQwv8Hdp7fsn3W0YpN81IU';
const LOCAL_TEST_HELPER_ALLOWLIST = new Set(['lib/e2eBootstrap.js', 'lib/testEnv.ts']);

function scanFiles(files: string[], label: string): { scanned: number; findings: string[] } {
  const findings: string[] = [];
  for (const file of files) {
    const rel = path.relative(ROOT, file).replace(/\\/g, '/');
    let content = fs.readFileSync(file, 'utf8');
    // Only allow the well-known public Supabase CLI local-dev demo token in local test bootstrappers (NEVER in app screens or web bundle)
    if (label === 'SOURCE' && LOCAL_TEST_HELPER_ALLOWLIST.has(rel)) {
      content = content.split(LOCAL_DEMO_SERVICE_JWT).join('[LOCAL_CLI_DEMO_JWT_OK]');
    }
    for (const pat of SECRET_PATTERNS) {
      if (pat.regex.test(content)) {
        findings.push(`[${label}] ${rel} -> ${pat.name}`);
      }
    }
  }
  return { scanned: files.length, findings };
}

function main() {
  const srcFiles = SOURCE_DIRS.flatMap((d) => walkFiles(path.join(ROOT, d), ['.ts', '.tsx', '.js', '.jsx']));
  const srcRes = scanFiles(srcFiles, 'SOURCE');

  // Also verify .env.example / .env.local EXPO_PUBLIC_ names
  const envFindings: string[] = [];
  for (const envFile of ['.env', '.env.local', '.env.staging', '.env.example']) {
    const p = path.join(ROOT, envFile);
    if (!fs.existsSync(p)) continue;
    for (const line of fs.readFileSync(p, 'utf8').split('\n')) {
      const key = line.split('=')[0].trim();
      if (key.startsWith('EXPO_PUBLIC_') && /(SECRET|PRIVATE|SERVICE_ROLE|PASSWORD|SELCOM_API|AI_KEY|GEMINI_API|OPENAI_API)/i.test(key)) {
        envFindings.push(`[ENV] ${envFile} exposes secret-named variable ${key}`);
      }
    }
  }

  let bundleRes = { scanned: 0, findings: [] as string[] };
  if (BUNDLE_DIR && fs.existsSync(BUNDLE_DIR)) {
    const bundleFiles = walkFiles(BUNDLE_DIR, ['.js', '.html']);
    bundleRes = scanFiles(bundleFiles, 'WEB_BUNDLE');
  }

  const allFindings = [...srcRes.findings, ...envFindings, ...bundleRes.findings];
  console.log(`Secrets Scan Summary:`);
  console.log(`  Source files scanned: ${srcRes.scanned} (${srcRes.findings.length} findings)`);
  console.log(`  Env files checked:    .env/.env.local/.env.staging/.env.example (${envFindings.length} findings)`);
  if (BUNDLE_DIR) {
    console.log(`  Web bundle scanned:   ${bundleRes.scanned} files in ${BUNDLE_DIR} (${bundleRes.findings.length} findings)`);
  }

  if (allFindings.length > 0) {
    console.error('\nSECRET LEAKS DETECTED:');
    for (const f of allFindings) console.error('  ✗ ' + f);
    process.exit(1);
  }
  console.log('✓ ZERO secrets or secret EXPO_PUBLIC_ variables found in source or web bundle!');
}

main();
