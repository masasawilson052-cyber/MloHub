import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ALLOWED_ANDROID_PERMISSIONS = new Set([
  'android.permission.INTERNET',
  'android.permission.ACCESS_NETWORK_STATE',
  'android.permission.POST_NOTIFICATIONS',
  'android.permission.ACCESS_FINE_LOCATION',
  'android.permission.ACCESS_COARSE_LOCATION',
  'android.permission.CAMERA',
  'android.permission.READ_MEDIA_IMAGES',
  'android.permission.READ_EXTERNAL_STORAGE',
  'android.permission.VIBRATE',
  'android.permission.WAKE_LOCK',
  'android.permission.RECEIVE_BOOT_COMPLETED',
  'android.permission.FOREGROUND_SERVICE',
  'com.google.android.c2dm.permission.RECEIVE',
]);

export const FORBIDDEN_ANDROID_PERMISSIONS = new Set([
  'android.permission.ACCESS_BACKGROUND_LOCATION',
  'android.permission.READ_SMS',
  'android.permission.RECEIVE_SMS',
  'android.permission.SEND_SMS',
  'android.permission.READ_CONTACTS',
  'android.permission.WRITE_CONTACTS',
  'android.permission.READ_CALL_LOG',
  'android.permission.RECORD_AUDIO',
]);

export function extractManifestPermissions(xml) {
  const matches = xml.matchAll(/<uses-permission[^>]*android:name="([^"]+)"/g);
  const perms = new Set();
  for (const m of matches) {
    perms.add(m[1]);
  }
  return Array.from(perms).sort();
}

export function auditAndroidPermissions(permissions) {
  const forbidden = permissions.filter((p) => FORBIDDEN_ANDROID_PERMISSIONS.has(p));
  const unexpected = permissions.filter(
    (p) => !ALLOWED_ANDROID_PERMISSIONS.has(p) && !FORBIDDEN_ANDROID_PERMISSIONS.has(p)
  );
  return {
    ok: forbidden.length === 0 && unexpected.length === 0,
    forbidden,
    unexpected,
  };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const root = process.cwd();
  const manifestIdx = process.argv.indexOf('--manifest');
  const manifestArg = manifestIdx >= 0 ? process.argv[manifestIdx + 1] : null;
  const manifestPath = manifestArg ? path.resolve(root, manifestArg) : null;

  if (manifestPath && fs.existsSync(manifestPath)) {
    const xml = fs.readFileSync(manifestPath, 'utf8');
    const perms = extractManifestPermissions(xml);
    console.log('Merged Android permissions:', perms);
    const res = auditAndroidPermissions(perms);
    if (!res.ok) {
      console.error('❌ Forbidden or unexpected Android permissions:', res);
      process.exit(1);
    }
    console.log(`✅ Android permissions audit PASSED (${perms.length} allowed permissions).`);
  } else {
    const appJson = JSON.parse(fs.readFileSync(path.join(root, 'app.json'), 'utf8'));
    const configPerms = appJson?.expo?.android?.permissions || [];
    const appConfigText = fs.readFileSync(path.join(root, 'app.config.ts'), 'utf8');
    const hasBlockedInConfig =
      configPerms.some((p) => FORBIDDEN_ANDROID_PERMISSIONS.has(p)) ||
      /isBackgroundLocationEnabled\s*:\s*true/.test(appConfigText);
    if (hasBlockedInConfig) {
      console.error('❌ Forbidden permission found in app.json/app.config.ts');
      process.exit(1);
    }
    console.log('✅ Android config permissions audit PASSED (no background location, SMS, or contacts).');
  }
}
