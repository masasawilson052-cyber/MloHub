import fs from 'node:fs';
import path from 'node:path';

function dirJsSizeKb(dir) {
  if (!fs.existsSync(dir)) return null;
  let total = 0;
  const walk = (d) => {
    for (const entry of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.(js|hbc|bundle)$/i.test(entry.name)) {
        total += fs.statSync(full).size;
      }
    }
  };
  walk(dir);
  return Math.round((total / 1024) * 10) / 10;
}

const dirs = process.argv.slice(2);
const targets = dirs.length > 0 ? dirs : ['dist-customer', 'dist-partner', 'dist-production'];
const report = {};
for (const d of targets) {
  const kb = dirJsSizeKb(path.resolve(process.cwd(), d));
  if (kb !== null) report[d] = `${kb} KB`;
}
console.log('Native/Web JS Bundle Sizes:', JSON.stringify(report, null, 2));
