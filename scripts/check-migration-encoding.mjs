import fs from 'node:fs';
import path from 'node:path';

const DIRS = ['supabase/migrations', 'supabase/tests'];
const CHECK_CRLF = process.platform !== 'win32';
const decoder = new TextDecoder('utf-8', { fatal: true });
const errors = [];

for (const dir of DIRS) {
  if (!fs.existsSync(dir)) continue;
  for (const name of fs.readdirSync(dir).sort()) {
    if (!name.endsWith('.sql')) continue;
    const filePath = path.join(dir, name);
    const buf = fs.readFileSync(filePath);

    if (buf.length >= 2 && ((buf[0] === 0xff && buf[1] === 0xfe) || (buf[0] === 0xfe && buf[1] === 0xff))) {
      errors.push(`${filePath}: UTF-16 BOM detected`);
      continue;
    }
    if (buf.includes(0x00)) {
      errors.push(`${filePath}: NUL byte (0x00) detected (likely UTF-16 or binary corruption)`);
      continue;
    }
    try {
      decoder.decode(buf);
    } catch {
      errors.push(`${filePath}: invalid UTF-8 byte sequence`);
      continue;
    }
    // A BOM at byte 0 is stripped by the Supabase CLI (and exists in an old migration); anywhere else Postgres rejects it.
    const bomAt = buf.indexOf(Buffer.from([0xef, 0xbb, 0xbf]), 1);
    if (bomAt !== -1) {
      const line = buf.subarray(0, bomAt).toString('utf8').split('\n').length;
      errors.push(`${filePath}: UTF-8 BOM (U+FEFF) at line ${line} (Postgres rejects it; usually pasted from a PowerShell-written file)`);
      continue;
    }
    if (CHECK_CRLF && buf.includes(Buffer.from('\r\n'))) {
      errors.push(`${filePath}: CRLF line endings detected (use LF)`);
    }
  }
}

if (errors.length > 0) {
  console.error('❌ SQL encoding check failed:');
  for (const e of errors) console.error('  -', e);
  process.exit(1);
}

console.log('✅ SQL encoding check PASSED (all migrations & tests are valid UTF-8 with 0 NUL/BOMs).');
