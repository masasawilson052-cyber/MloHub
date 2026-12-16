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
const P51_RLS_FILE = '20261215000012_p5_1_rls_policies_permissions.sql';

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

function checkBalancedParens(sql, label) {
  let depth = 0;
  let inSingle = false;
  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    if (!inSingle && ch === '-' && sql[i + 1] === '-') {
      const nl = sql.indexOf('\n', i);
      if (nl === -1) break;
      i = nl;
      continue;
    }
    if (!inSingle && ch === '/' && sql[i + 1] === '*') {
      const end = sql.indexOf('*/', i + 2);
      if (end === -1) return `${label}: unterminated block comment`;
      i = end + 1;
      continue;
    }
    if (ch === "'" && sql[i - 1] !== '\\') {
      inSingle = !inSingle;
      continue;
    }
    if (!inSingle) {
      if (ch === '(') depth++;
      else if (ch === ')') {
        depth--;
        if (depth < 0) return `${label}: extra closing parenthesis ')' at offset ${i}`;
      }
    }
  }
  if (depth !== 0) return `${label}: unclosed parenthesis '(' (remaining depth=${depth})`;
  return null;
}

function replaceBalancedCall(sql, fnPattern, replacement) {
  const re = new RegExp(`(?:public\\.)?\\b${fnPattern}\\s*\\(`, 'gi');
  let out = '';
  let lastIdx = 0;
  let m;
  while ((m = re.exec(sql)) !== null) {
    const start = m.index;
    const openParen = m.index + m[0].length - 1;
    let depth = 1;
    let i = openParen + 1;
    let inSingle = false;
    while (i < sql.length && depth > 0) {
      const ch = sql[i];
      if (ch === "'" && sql[i - 1] !== '\\') inSingle = !inSingle;
      else if (!inSingle) {
        if (ch === '(') depth++;
        else if (ch === ')') depth--;
      }
      i++;
    }
    out += sql.slice(lastIdx, start) + replacement;
    lastIdx = i;
    re.lastIndex = i;
  }
  out += sql.slice(lastIdx);
  return out;
}

function normalizeGuards(sql) {
  let out = sql.replace(/\r\n/g, '\n');
  for (const fn of [
    'require_admin_aal2',
    'require_finance_admin_aal2',
    'require_admin_permission_aal2',
    'is_super_admin',
    'is_finance_admin',
    'is_platform_admin',
    'is_admin',
    'has_admin_permission',
  ]) {
    out = replaceBalancedCall(out, fn, '__ADMIN_GUARD__');
  }
  out = out.replace(
    /EXISTS\s*\(\s*SELECT\s+1\s+FROM\s+public\.profiles\s+\w*\s*WHERE\s+\w*\.?id\s*=\s*auth\.uid\(\)\s+AND\s+\w*\.?role\s+IN\s*\(\s*'ADMIN'\s*,\s*'SUPER_ADMIN'\s*\)\s*\)/gi,
    '__ADMIN_GUARD__'
  );
  return out.trim();
}

const allFiles = fs
  .readdirSync(MIGRATIONS_DIR)
  .filter((f) => f.endsWith('.sql'))
  .sort();

const prevDefs = new Map();
const prevPolicies = new Map();

for (const f of allFiles) {
  if (f >= '20261215000007') break;
  const txt = fs.readFileSync(path.join(MIGRATIONS_DIR, f), 'utf8');
  for (const [name, body] of extractFunctions(txt).entries()) {
    prevDefs.set(name, { file: f, body });
  }
  const dropRe = /DROP\s+POLICY(?:\s+IF\s+EXISTS)?\s+"?([^"\n]+?)"?\s+ON\s+(?:(public|storage)\.)?"?([a-zA-Z0-9_]+)"?\s*;/gi;
  let m;
  while ((m = dropRe.exec(txt)) !== null) {
    prevPolicies.delete(`${m[2] || 'public'}.${m[3]}::${m[1].trim()}`);
  }
  const createRe = /CREATE\s+POLICY\s+"?([^"\n]+?)"?\s+ON\s+(?:(public|storage)\.)?"?([a-zA-Z0-9_]+)"?[\s\S]*?;/gi;
  while ((m = createRe.exec(txt)) !== null) {
    prevPolicies.set(`${m[2] || 'public'}.${m[3]}::${m[1].trim()}`, { file: f, sql: m[0].trim() });
  }
}

let checkedFns = 0;
let checkedPols = 0;
const failures = [];

for (const file of P51_RPC_FILES) {
  const fullPath = path.join(MIGRATIONS_DIR, file);
  if (!fs.existsSync(fullPath)) continue;
  const fns = extractFunctions(fs.readFileSync(fullPath, 'utf8'));
  for (const [name, newBody] of fns.entries()) {
    checkedFns++;
    const parenErr = checkBalancedParens(newBody, `${file}:${name}`);
    if (parenErr) failures.push(parenErr);

    const prev = prevDefs.get(name);
    if (!prev) {
      failures.push(`${file}: ${name} has no previous definition before 20261215000007`);
      continue;
    }
    if (normalizeGuards(prev.body) !== normalizeGuards(newBody)) {
      failures.push(`${file}: ${name} (prev: ${prev.file}) changed non-guard SQL or parenthesis structure.`);
    }
  }
}

const rlsPath = path.join(MIGRATIONS_DIR, P51_RLS_FILE);
if (fs.existsSync(rlsPath)) {
  const rlsSql = fs.readFileSync(rlsPath, 'utf8');
  const createRe = /CREATE\s+POLICY\s+"?([^"\n]+?)"?\s+ON\s+(?:(public|storage)\.)?"?([a-zA-Z0-9_]+)"?[\s\S]*?;/gi;
  let m;
  while ((m = createRe.exec(rlsSql)) !== null) {
    checkedPols++;
    const key = `${m[2] || 'public'}.${m[3]}::${m[1].trim()}`;
    const newPol = m[0].trim();
    const parenErr = checkBalancedParens(newPol, `${P51_RLS_FILE}:${key}`);
    if (parenErr) failures.push(parenErr);

    const cmdM = newPol.match(/\bFOR\s+(ALL|SELECT|INSERT|UPDATE|DELETE)\b/i);
    const cmd = cmdM ? cmdM[1].toUpperCase() : 'ALL';
    if (cmd !== 'SELECT' && /has_admin_permission\('[^']*\.view'\)/i.test(newPol)) {
      failures.push(`${P51_RLS_FILE}:${key} (${cmd}) must not use a .view permission`);
    }

    const prev = prevPolicies.get(key);
    if (!prev) {
      failures.push(`${P51_RLS_FILE}: ${key} has no previous policy before 20261215000007`);
      continue;
    }
    if (normalizeGuards(prev.sql) !== normalizeGuards(newPol)) {
      failures.push(`${P51_RLS_FILE}: ${key} (prev: ${prev.file}) changed non-guard SQL or parenthesis structure.`);
    }
  }
}

if (failures.length > 0) {
  console.error(`GUARD-ONLY DIFF FAILED (${failures.length} error(s)):\n` + failures.slice(0, 20).join('\n'));
  process.exit(1);
}

console.log(
  `GUARD-ONLY DIFF PASSED: ${checkedFns} recreated functions + ${checkedPols} RLS policies verified (balanced parens, byte-identical surrounding SQL, write-policy check).`
);
