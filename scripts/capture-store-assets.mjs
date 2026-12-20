import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

const STAGING_URL = process.env.STAGING_URL || 'https://mlohub--staging.expo.app';
const OUT_DIR = path.join(process.cwd(), 'store', 'screenshots');

const CUSTOMER_SCREENS = [
  { name: '01_customer_home', route: '/' },
  { name: '02_customer_explore', route: '/explore' },
  { name: '03_customer_cart_checkout', route: '/(tabs)/orders' },
  { name: '04_customer_login_phone', route: '/auth/login?type=customer' },
  { name: '05_customer_privacy', route: '/legal/privacy' },
  { name: '06_customer_delete_account', route: '/account/delete' },
];

const PARTNER_SCREENS = [
  { name: '01_partner_login', route: '/auth/login?type=restaurant' },
  { name: '02_partner_portal', route: '/restaurant-portal' },
  { name: '03_partner_kitchen', route: '/restaurant-portal?tab=kitchen' },
  { name: '04_partner_deliveries', route: '/restaurant-portal?tab=deliveries' },
  { name: '05_partner_offers', route: '/restaurant-portal?tab=offers' },
  { name: '06_partner_settings', route: '/restaurant-portal?tab=settings' },
];

async function capture() {
  fs.mkdirSync(path.join(OUT_DIR, 'customer'), { recursive: true });
  fs.mkdirSync(path.join(OUT_DIR, 'partner'), { recursive: true });

  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({ viewport: { width: 412, height: 915 } });
    const page = await context.newPage();

    for (const s of CUSTOMER_SCREENS) {
      await page.goto(`${STAGING_URL}${s.route}`, { waitUntil: 'networkidle', timeout: 30000 }).catch(() => {});
      await page.waitForTimeout(800);
      await page.screenshot({ path: path.join(OUT_DIR, 'customer', `${s.name}.png`) });
    }

    for (const s of PARTNER_SCREENS) {
      await page.goto(`${STAGING_URL}${s.route}`, { waitUntil: 'networkidle', timeout: 30000 }).catch(() => {});
      await page.waitForTimeout(800);
      await page.screenshot({ path: path.join(OUT_DIR, 'partner', `${s.name}.png`) });
    }
    console.log(`✅ Store screenshots captured in ${OUT_DIR}`);
  } finally {
    await browser.close();
  }
}

capture().catch((err) => {
  console.error('❌ Failed to capture store screenshots:', err);
  process.exit(1);
});
