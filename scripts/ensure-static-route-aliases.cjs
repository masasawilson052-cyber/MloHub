/**
 * Ensures folder index routes exported by Expo Router static rendering
 * (e.g., dist-staging/admin/index.html, dist-staging/restaurant-portal/index.html)
 * also have sibling <route>.html files so EAS Hosting serves HTTP 200 on both
 * /admin and /admin/, /restaurant-portal and /restaurant-portal/, etc.
 */
const fs = require('node:fs');
const path = require('node:path');

const targetDir = path.resolve(process.cwd(), process.argv[2] || 'dist-staging');
if (!fs.existsSync(targetDir)) {
  console.error(`[route-aliases] Directory not found: ${targetDir}`);
  process.exit(1);
}

let copied = 0;
for (const entry of fs.readdirSync(targetDir, { withFileTypes: true })) {
  if (!entry.isDirectory()) continue;
  if (entry.name.startsWith('_') || entry.name.startsWith('(') || entry.name === 'assets' || entry.name === 'icons') {
    continue;
  }
  const indexFile = path.join(targetDir, entry.name, 'index.html');
  const siblingHtml = path.join(targetDir, `${entry.name}.html`);
  if (fs.existsSync(indexFile) && !fs.existsSync(siblingHtml)) {
    fs.copyFileSync(indexFile, siblingHtml);
    copied += 1;
  }
}

console.log(`[route-aliases] Ensured ${copied} static route alias(es) in ${path.basename(targetDir)}.`);
