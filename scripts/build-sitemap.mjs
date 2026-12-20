import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export function filterActiveRestaurants(rows) {
  return (rows || []).filter(
    (r) =>
      r &&
      r.id &&
      r.is_active === true &&
      r.is_published === true &&
      r.archived_at == null
  );
}

export function buildSitemapXml(restaurants, baseUrl = 'https://mlohub.co.tz') {
  const cleanBase = baseUrl.replace(/\/+$/, '');
  const active = filterActiveRestaurants(restaurants);
  const urls = [
    `<url><loc>${cleanBase}/</loc><changefreq>daily</changefreq><priority>1.0</priority></url>`,
    ...active.map(
      (r) =>
        `<url><loc>${cleanBase}/restaurant/${encodeURIComponent(String(r.id))}</loc><changefreq>daily</changefreq><priority>0.8</priority></url>`
    ),
  ];

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...urls,
    '</urlset>',
    '',
  ].join('\n');
}

export function buildRobotsTxt({ isStaging = false, baseUrl = 'https://mlohub.co.tz' } = {}) {
  if (isStaging) {
    return ['User-agent: *', 'Disallow: /', ''].join('\n');
  }
  const cleanBase = baseUrl.replace(/\/+$/, '');
  return [
    'User-agent: *',
    'Allow: /',
    'Disallow: /admin',
    'Disallow: /restaurant-portal',
    'Disallow: /auth',
    'Disallow: /account',
    '',
    `Sitemap: ${cleanBase}/sitemap.xml`,
    '',
  ].join('\n');
}

async function fetchActiveRestaurantsFromSupabase() {
  const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || '';
  const anonKey =
    process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  if (!supabaseUrl || !anonKey) return [];

  try {
    const resp = await fetch(
      `${supabaseUrl.replace(/\/+$/, '')}/rest/v1/restaurants?select=id,is_active,is_published,archived_at&is_active=eq.true&is_published=eq.true&archived_at=is.null&limit=1000`,
      {
        headers: {
          apikey: anonKey,
          Authorization: `Bearer ${anonKey}`,
        },
      }
    );
    if (!resp.ok) return [];
    const data = await resp.json();
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

const isCli =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isCli) {
  (async () => {
    const targetDir = path.resolve(process.argv[2] || path.join(process.cwd(), 'dist-production'));
    const isStaging =
      process.env.EXPO_PUBLIC_APP_ENV === 'staging' || targetDir.includes('dist-staging');
    const baseUrl =
      process.env.EXPO_PUBLIC_APP_URL ||
      (isStaging ? 'https://mlohub--staging.expo.app' : 'https://mlohub.co.tz');

    const restaurants = isStaging ? [] : await fetchActiveRestaurantsFromSupabase();
    if (!fs.existsSync(targetDir)) {
      fs.mkdirSync(targetDir, { recursive: true });
    }
    fs.writeFileSync(path.join(targetDir, 'sitemap.xml'), buildSitemapXml(restaurants, baseUrl), 'utf8');
    fs.writeFileSync(path.join(targetDir, 'robots.txt'), buildRobotsTxt({ isStaging, baseUrl }), 'utf8');
    console.log(`✅ Generated sitemap.xml (${filterActiveRestaurants(restaurants).length} active restaurants) and robots.txt (staging=${isStaging}) in ${targetDir}`);
  })();
}
