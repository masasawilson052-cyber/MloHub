/**
 * Ensures folder index routes exported by Expo Router static rendering
 * (e.g., dist-staging/admin/index.html, dist-staging/restaurant-portal/index.html)
 * also have sibling <route>.html files so EAS Hosting serves HTTP 200 on both
 * /admin and /admin/, /restaurant-portal and /restaurant-portal/, etc.
 * Also stamps __MLOHUB_BUILD_ID__ in dist-<env>/sw.js with the current build ID / SHA.
 */
const fs = require('node:fs');
const path = require('node:path');
const { execSync } = require('node:child_process');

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

function resolveBuildId() {
  const envSha = (process.env.GITHUB_SHA || process.env.BUILD_ID || '').trim();
  if (envSha) return envSha.slice(0, 12);
  try {
    return execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] })
      .toString('utf8')
      .trim();
  } catch {
    return String(Date.now());
  }
}

const swPath = path.join(targetDir, 'sw.js');
if (fs.existsSync(swPath)) {
  const buildId = resolveBuildId();
  const swSrc = fs.readFileSync(swPath, 'utf8');
  if (swSrc.includes('__MLOHUB_BUILD_ID__')) {
    fs.writeFileSync(swPath, swSrc.replace(/__MLOHUB_BUILD_ID__/g, buildId), 'utf8');
    console.log(`[route-aliases] Stamped sw.js BUILD_ID=${buildId} in ${path.basename(targetDir)}.`);
  }
}

console.log(`[route-aliases] Ensured ${copied} static route alias(es) in ${path.basename(targetDir)}.`);
