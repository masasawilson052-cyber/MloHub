import * as fs from 'node:fs';
import * as path from 'node:path';
import { buildExpoConfig } from '../app.config';

function readPngDimensions(filePath: string): { width: number; height: number } {
  const buf = fs.readFileSync(filePath);
  if (buf.length < 24 || buf[0] !== 0x89 || buf[1] !== 0x50 || buf[2] !== 0x4e || buf[3] !== 0x47) {
    throw new Error(`Not a valid PNG file: ${filePath}`);
  }
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
  };
}

function walkFiles(dir: string, out: string[] = []): string[] {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(full, out);
    } else if (/\.(ts|tsx|js|jsx|json|html|webmanifest|css)$/i.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

export async function runBrandConfigTests(): Promise<{ passed: number; failed: number }> {
  let passed = 0;
  let failed = 0;

  const assert = (cond: boolean, label: string) => {
    if (cond) {
      passed++;
    } else {
      console.error(`  FAIL [brandConfig]: ${label}`);
      failed++;
    }
  };

  const root = path.resolve(__dirname, '..');
  const existsRel = (rel: string) => fs.existsSync(path.join(root, rel.replace(/^\.\//, '')));

  // 1. buildExpoConfig for customer & partner
  for (const variant of ['customer', 'partner'] as const) {
    const cfg = buildExpoConfig({ APP_VARIANT: variant });
    const isPartner = variant === 'partner';

    assert(
      typeof cfg.icon === 'string' && existsRel(cfg.icon),
      `${variant}: icon exists on disk (${cfg.icon})`
    );
    assert(
      typeof cfg.ios?.icon === 'string' && existsRel(cfg.ios.icon),
      `${variant}: ios.icon exists on disk (${cfg.ios?.icon})`
    );

    const adaptive = cfg.android?.adaptiveIcon;
    assert(
      Boolean(adaptive?.foregroundImage && existsRel(adaptive.foregroundImage)),
      `${variant}: adaptiveIcon.foregroundImage exists`
    );
    assert(
      Boolean(adaptive?.backgroundImage && existsRel(adaptive.backgroundImage)),
      `${variant}: adaptiveIcon.backgroundImage exists`
    );
    assert(
      Boolean(adaptive?.monochromeImage && existsRel(adaptive.monochromeImage)),
      `${variant}: adaptiveIcon.monochromeImage exists`
    );
    assert(
      adaptive?.backgroundColor === (isPartner ? '#14110F' : '#FF5A1F'),
      `${variant}: adaptiveIcon backgroundColor is ${isPartner ? '#14110F' : '#FF5A1F'}`
    );

    const splashEntries = (cfg.plugins || []).filter(
      (p) => (Array.isArray(p) ? p[0] : p) === 'expo-splash-screen'
    );
    assert(splashEntries.length === 1, `${variant}: exactly 1 expo-splash-screen plugin entry`);
    const splashOpts = (Array.isArray(splashEntries[0]) ? splashEntries[0][1] : {}) as Record<string, any>;
    assert(
      splashOpts.backgroundColor === (isPartner ? '#14110F' : '#FF5A1F'),
      `${variant}: splash backgroundColor matches variant`
    );
    if (!isPartner) {
      assert(
        splashOpts.dark?.backgroundColor === '#0F0F10' &&
          typeof splashOpts.dark?.image === 'string' &&
          existsRel(splashOpts.dark.image),
        'customer: splash defines dark mode image and #0F0F10 background'
      );
    }

    const notifEntries = (cfg.plugins || []).filter(
      (p) => (Array.isArray(p) ? p[0] : p) === 'expo-notifications'
    );
    assert(notifEntries.length === 1, `${variant}: exactly 1 expo-notifications plugin entry`);
    const notifOpts = (Array.isArray(notifEntries[0]) ? notifEntries[0][1] : {}) as Record<string, any>;
    assert(
      typeof notifOpts.icon === 'string' && existsRel(notifOpts.icon),
      `${variant}: notification icon exists`
    );
    assert(notifOpts.color === '#FF5A1F', `${variant}: notification color is #FF5A1F`);
    assert(
      Array.isArray(notifOpts.sounds) && notifOpts.sounds.includes('./assets/sounds/new-order-chime.wav'),
      `${variant}: notification sounds preserved`
    );

    assert(
      cfg.android?.package === (isPartner ? 'com.mlohub.partner' : 'com.mlohub.app'),
      `${variant}: package id unchanged`
    );
  }

  // 2. Web manifest checks
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'public/manifest.webmanifest'), 'utf8'));
  const icons = Array.isArray(manifest.icons) ? manifest.icons : [];
  assert(
    icons.filter((i: any) => i.purpose === 'maskable').length === 1,
    'manifest.webmanifest has exactly 1 maskable icon'
  );
  assert(
    !icons.some((i: any) => String(i.purpose || '').includes('any maskable')),
    'manifest.webmanifest has no icon marked "any maskable"'
  );
  assert(
    icons.every((i: any) => existsRel(`public${i.src}`)),
    'every manifest icon path exists under public/'
  );

  // 3. PNG header dimension checks
  const pngExpectations: Array<[string, number, number]> = [
    ['assets/brand/v2/customer/ios/icon-1024.png', 1024, 1024],
    ['assets/brand/v2/partner/ios/icon-1024.png', 1024, 1024],
    ['assets/brand/v2/customer/store/play-store-icon-512.png', 512, 512],
    ['assets/brand/v2/customer/android/adaptive-foreground.png', 432, 432],
    ['assets/brand/v2/customer/android/adaptive-background.png', 432, 432],
    ['assets/brand/v2/customer/android/adaptive-monochrome.png', 432, 432],
    ['assets/brand/v2/notification/notification-icon.png', 96, 96],
    ['public/icons/android-chrome-192.png', 192, 192],
    ['public/icons/android-chrome-512.png', 512, 512],
    ['public/icons/maskable-512.png', 512, 512],
  ];
  for (const [rel, w, h] of pngExpectations) {
    const dims = readPngDimensions(path.join(root, rel));
    assert(dims.width === w && dims.height === h, `${rel} is ${w}x${h} (got ${dims.width}x${dims.height})`);
  }

  // 4. MloHubLogo component contract
  const logoSrc = fs.readFileSync(path.join(root, 'components/brand/MloHubLogo.tsx'), 'utf8');
  assert(
    logoSrc.includes("'wordmark'") && logoSrc.includes("'mark'") && logoSrc.includes("'app-icon'"),
    'MloHubLogo supports wordmark, mark, and app-icon variants'
  );
  assert(
    logoSrc.includes("accessibilityRole: 'image'") &&
      logoSrc.includes("'MloHub Partner'") &&
      logoSrc.includes('accessibilityElementsHidden: true'),
    'MloHubLogo supports accessible image labels and decorative hiding'
  );

  // 5. Repo scan: no old orange/cream hexes (#FA541C, #FF541F, #FAF8F3) in app, components, public, config
  const forbiddenHex = /#(?:FA541C|FF541F|FAF8F3)/i;
  const filesToScan = [
    ...walkFiles(path.join(root, 'app')),
    ...walkFiles(path.join(root, 'components')),
    ...walkFiles(path.join(root, 'public')),
    path.join(root, 'app.json'),
    path.join(root, 'app.config.ts'),
  ];
  const offendingFiles = filesToScan.filter((f) => forbiddenHex.test(fs.readFileSync(f, 'utf8')));
  assert(
    offendingFiles.length === 0,
    `No old #FA541C/#FF541F/#FAF8F3 hexes in app/components/public/config (found: ${offendingFiles.join(', ')})`
  );

  return { passed, failed };
}
