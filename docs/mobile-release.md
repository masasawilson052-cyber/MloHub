# MloHub Mobile Release Process (Android)

## 1. When a Store Build Is Required vs OTA Update
- **New Store Build Required (`eas build`)**: Whenever `node scripts/check-native-fingerprint.mjs` fails with `"bump version"` (changes to `app.config.ts` / `app.json` native fields, `eas.json`, Android permissions/intentFilters, `assets/icon*` / `splash*` / sounds, or native dependencies). Bump `expo.version` in `app.json`, run `node scripts/check-native-fingerprint.mjs --update`, and build new APKs/AABs.
- **OTA Update Enough (`eas update`)**: Pure JS/TS/i18n/UI/style changes with no native fingerprint change.

## 2. Release Cadence
1. **Preview Channel First (Staging):**
   ```bash
   eas update --branch preview --message "<summary>"
   ```
   Verify on `customer-preview` and `partner-preview` Android builds.
2. **Production 10% Rollout:**
   ```bash
   eas update --branch production --rollout-percentage 10 --message "<summary>"
   ```
3. **Monitor Sentry for 1 Hour:**
   Watch `mlohub-app` (`environment:production`) in Sentry for **1 hour** — confirm crash-free sessions remain **>= 99.8%** and no new production issues spike.
4. **Promote to 100%:**
   ```bash
   eas update --branch production --rollout-percentage 100
   ```
5. **Rollback (if crash-free drops or a regression appears):**
   ```bash
   eas update:rollback --branch production
   ```
   Alternatively, use `platform_app_versions` in **Admin → Settings → App Versions** to raise `min_supported_version` if an older native binary must be blocked (`BLOCK` gate).
