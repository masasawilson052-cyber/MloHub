import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const FORBIDDEN_PRODUCTION_STRINGS = [
  { token: 'staging-test-payment', reason: 'staging edge function name' },
  { token: 'SANDBOX', reason: 'sandbox mode token' },
  { token: 'Mama Amina', reason: 'demo fixture restaurant' },
  { token: 'Kibo Mchemsho', reason: 'demo fixture restaurant' },
  { token: 'frank.mlaki', reason: 'demo fixture user' },
  { token: 'kjyclojgzeepxksjyzuq', reason: 'staging Supabase project ref' },
];

export function checkProductionBundle(distDir) {
  const resolved = path.resolve(process.cwd(), distDir);
  if (!fs.existsSync(resolved)) {
    return { ok: false, hits: [{ file: resolved, token: 'MISSING_DIR', reason: 'Directory does not exist' }] };
  }

  const hits = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (/\.(js|html|json)$/i.test(entry.name) && !entry.name.endsWith('.js.map')) {
        const content = fs.readFileSync(full, 'utf8');
        for (const rule of FORBIDDEN_PRODUCTION_STRINGS) {
          if (content.includes(rule.token)) {
            hits.push({ file: path.relative(resolved, full), token: rule.token, reason: rule.reason });
          }
        }
      }
    }
  };
  walk(resolved);

  return { ok: hits.length === 0, hits };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const target = process.argv[2] || 'dist-production';
  const res = checkProductionBundle(target);
  if (!res.ok) {
    console.error('❌ Production bundle check FAILED:', res.hits);
    process.exit(1);
  }
  console.log(`✅ Production bundle check PASSED (${target}).`);
}
