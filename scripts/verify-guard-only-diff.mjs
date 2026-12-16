import fs from 'node:fs';
import path from 'node:path';

const MIGRATIONS_DIR = path.resolve(process.cwd(), 'supabase', 'migrations');
const P51_RPC_FILES = [
  '20261215000007_p5_1_rpcs_ops.sql',
  '20261215000008_p5_1_rpcs_support_and_moderation.sql',
  '20261215000009_p5_1_rpcs_restaurants.sql',
  '20261215000010_p5_1_rpcs_finance.sql',
  '20261215000011_p5_1_rpcs_settings.sql',
];

function extractFunctions(sql) {
  const out = new Map();
  const re =
    /CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+(?:public\.)?([a-zA-Z0-9_]+)\s*\([\s\S]*?(?=\n(?:CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION|REVOKE|GRANT|DROP|ALTER|CREATE\s+TRIGGER|CREATE\s+TABLE|CREATE\s+INDEX|INSERT|UPDATE|DO\s+\$\$|--\s*===|--\s*Source:|$))/gi;
  let m;
  while ((m = re.exec(sql)) !== null) {
    out.set(m[1], m[0].trim());
  }
  return out;
}

function isGuardLine(line) {
  const t = line.trim();
  if (!t) return true;
  if (
    /(?:is_admin|is_super_admin|is_finance_admin|require_admin_aal2|require_finance_admin_aal2|has_admin_permission|require_admin_permission_aal2)\s*\(/i.test(
      t
    )
  ) {
    return true;
  }
  if (/^RAISE\s+EXCEPTION\s+'403\b/i.test(t)) return true;
  if (/^(?:IF|ELSIF|AND|OR|END\s+IF;?)$/i.test(t)) return true;
  if (/^auth\.uid\(\)\s+IS\s+NULL\b/i.test(t)) return true;
  if (/^auth\.role\(\)\s+(?:IS\s+DISTINCT\s+FROM|=|<>)\s+'service_role'/i.test(t)) return true;
  if (/^COALESCE\(auth\.role\(\)/i.test(t)) return true;
  if (/^\(?auth\.jwt\(\)\s*->>\s*'role'\)?\s*(=|<>|IS\s+DISTINCT\s+FROM)\s*'service_role'/i.test(t)) return true;
  return false;
}

function stripGuardLines(fnSql) {
  return fnSql
    .replace(/\r\n/g, '\n')
    .split('\n')
    .filter((l) => !isGuardLine(l))
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}

const allFiles = fs
  .readdirSync(MIGRATIONS_DIR)
  .filter((f) => f.endsWith('.sql'))
  .sort();

const prevDefs = new Map();
for (const f of allFiles) {
  if (f >= '20261215000007') break;
  const fns = extractFunctions(fs.readFileSync(path.join(MIGRATIONS_DIR, f), 'utf8'));
  for (const [name, body] of fns.entries()) {
    prevDefs.set(name, { file: f, body });
  }
}

let checked = 0;
const failures = [];

for (const file of P51_RPC_FILES) {
  const fullPath = path.join(MIGRATIONS_DIR, file);
  if (!fs.existsSync(fullPath)) continue;
  const fns = extractFunctions(fs.readFileSync(fullPath, 'utf8'));
  for (const [name, newBody] of fns.entries()) {
    checked++;
    const prev = prevDefs.get(name);
    if (!prev) {
      failures.push(`${file}: ${name} has no previous definition before 20261215000007`);
      continue;
    }
    const oldLines = stripGuardLines(prev.body);
    const newLines = stripGuardLines(newBody);
    const maxLen = Math.max(oldLines.length, newLines.length);
    for (let i = 0; i < maxLen; i++) {
      if (oldLines[i] !== newLines[i]) {
        failures.push(
          `${file}: ${name} (prev: ${prev.file}) non-guard diff at line ${i + 1}:\n  OLD: ${oldLines[i] ?? '<EOF>'}\n  NEW: ${newLines[i] ?? '<EOF>'}`
        );
        break;
      }
    }
  }
}

if (failures.length > 0) {
  console.error(`GUARD-ONLY DIFF FAILED (${failures.length} error(s)):\n` + failures.join('\n\n'));
  process.exit(1);
}

console.log(`GUARD-ONLY DIFF PASSED: ${checked} recreated functions verified across ${P51_RPC_FILES.length} P5-1 RPC files.`);
