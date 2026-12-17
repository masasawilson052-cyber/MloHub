import fs from 'node:fs';
import path from 'node:path';

const target = path.resolve(process.cwd(), 'tests/runAllSuites.ts');
const lines = fs.readFileSync(target, 'utf8').split(/\r?\n/);

const violations = [];
for (let i = 0; i < lines.length; i += 1) {
  const line = lines[i];
  const stripped = line.replace(/\/\/.*$/, '');
  if (/\bpassed\s*\+=\s*\d+/.test(stripped)) {
    violations.push({ line: i + 1, text: line.trim() });
  }
}

if (violations.length > 0) {
  console.error('❌ Typed test counts (passed += <number>) are forbidden in tests/runAllSuites.ts:');
  for (const v of violations) {
    console.error(`  Line ${v.line}: ${v.text}`);
  }
  process.exit(1);
}

console.log('✅ Zero typed test counts (passed += <number>) in tests/runAllSuites.ts.');
