#!/usr/bin/env node
/**
 * scripts/latest-function.mjs <function_name>
 * Scans supabase/migrations/*.sql in chronological order and prints the latest
 * CREATE [OR REPLACE] FUNCTION definition for <function_name>.
 */
import fs from 'node:fs';
import path from 'node:path';

const fnName = process.argv[2];
if (!fnName) {
  console.error('Usage: node scripts/latest-function.mjs <function_name>');
  process.exit(1);
}

const migrationsDir = path.resolve(process.cwd(), 'supabase', 'migrations');
const files = fs
  .readdirSync(migrationsDir)
  .filter((f) => f.endsWith('.sql'))
  .sort();

const escaped = fnName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const headerRe = new RegExp(
  `CREATE\\s+(?:OR\\s+REPLACE\\s+)?FUNCTION\\s+(?:public\\.)?${escaped}\\s*\\(`,
  'i'
);

let latest = null;

for (const file of files) {
  const fullPath = path.join(migrationsDir, file);
  const content = fs.readFileSync(fullPath, 'utf8');
  const lines = content.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    if (!headerRe.test(lines[i])) continue;

    // Capture until the matching dollar-quote terminator ($tag$; or $$;)
    let dollarTag = null;
    let endLine = i;
    for (let j = i; j < lines.length; j++) {
      const line = lines[j];
      if (!dollarTag) {
        const m = line.match(/AS\s+(\$[A-Za-z0-9_]*\$)/i) || line.match(/(\$[A-Za-z0-9_]*\$)\s*$/);
        if (m) {
          dollarTag = m[1];
          // Check if closing tag is on the same line after opening tag
          const firstIdx = line.indexOf(dollarTag);
          if (line.indexOf(dollarTag, firstIdx + dollarTag.length) !== -1) {
            endLine = j;
            break;
          }
        }
      } else if (line.includes(dollarTag)) {
        endLine = j;
        break;
      }
      endLine = j;
    }

    latest = {
      file,
      startLine: i + 1,
      endLine: endLine + 1,
      body: lines.slice(i, endLine + 1).join('\n'),
    };
  }
}

if (!latest) {
  console.error(`Function "${fnName}" not found in supabase/migrations/*.sql`);
  process.exit(1);
}

console.log(`-- Latest definition of ${fnName}`);
console.log(`-- File: supabase/migrations/${latest.file} (lines ${latest.startLine}-${latest.endLine})\n`);
console.log(latest.body);
