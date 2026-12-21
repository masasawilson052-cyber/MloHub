import assert from 'node:assert/strict';
import { DESKTOP_MIN_WIDTH } from '../constants/layout';
import { Breakpoints } from '../theme/breakpoints';
import {
  darkColors,
  lightColors,
  migrateAndLoadThemePreference,
  StorageLike,
  THEME_STORAGE_KEY,
  ThemeColors,
} from '../theme/palettes';
import { DarkTokens } from '../theme/tokens';

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const num = parseInt(full, 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function relativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(fg: string, bg: string): number {
  const l1 = relativeLuminance(fg);
  const l2 = relativeLuminance(bg);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

export async function runDesignTokensTests(): Promise<{ passed: number; failed: number }> {
  let passed = 0;
  let failed = 0;

  async function check(label: string, fn: () => void | Promise<void>) {
    try {
      await fn();
      console.log(`  [PASS] ${label}`);
      passed++;
    } catch (err) {
      console.error(`  [FAIL] ${label}:`, err instanceof Error ? err.message : err);
      failed++;
    }
  }

  await check('UI-01: WCAG AA contrast (>= 4.5:1) holds for all required light and dark pairs', () => {
    for (const [modeName, p] of [
      ['light', lightColors],
      ['dark', darkColors],
    ] as const) {
      for (const fgKey of ['textPrimary', 'textSecondary', 'textMuted'] as const) {
        for (const bgKey of ['appBackground', 'surface', 'surfaceMuted'] as const) {
          const ratio = contrastRatio(p[fgKey], p[bgKey]);
          assert(ratio >= 4.5, `${modeName} ${fgKey} on ${bgKey} = ${ratio.toFixed(2)} (< 4.5)`);
        }
      }
      assert(contrastRatio(p.onPrimary, p.primary) >= 4.5, `${modeName} onPrimary on primary < 4.5`);
      for (const linkOrSem of ['primary', 'success', 'warning', 'danger'] as const) {
        for (const bgKey of ['appBackground', 'surface'] as const) {
          const ratio = contrastRatio(p[linkOrSem], p[bgKey]);
          assert(ratio >= 4.5, `${modeName} ${linkOrSem} on ${bgKey} = ${ratio.toFixed(2)} (< 4.5)`);
        }
      }
      assert(contrastRatio(p.info, p.appBackground) >= 4.5, `${modeName} info on appBackground < 4.5`);
    }
  });

  await check('UI-01: every ThemeColors key is populated in both lightColors and darkColors', () => {
    const lightKeys = Object.keys(lightColors) as (keyof ThemeColors)[];
    const darkKeys = Object.keys(darkColors) as (keyof ThemeColors)[];
    assert.equal(lightKeys.length, darkKeys.length);
    for (const k of lightKeys) {
      assert(typeof lightColors[k] === 'string' && lightColors[k].length > 0, `Missing light.${k}`);
      assert(typeof darkColors[k] === 'string' && darkColors[k].length > 0, `Missing dark.${k}`);
    }
  });

  await check('UI-01: dark onPrimary is ink (#14110F) and primary matches DarkTokens.primary', () => {
    assert.equal(darkColors.onPrimary, '#14110F');
    assert.equal(darkColors.primary, DarkTokens.primary);
  });

  await check('UI-01: DESKTOP_MIN_WIDTH equals Breakpoints.desktop (1024)', () => {
    assert.equal(DESKTOP_MIN_WIDTH, Breakpoints.desktop);
    assert.equal(DESKTOP_MIN_WIDTH, 1024);
  });

  await check('UI-01: empty storage resolves to SYSTEM while stored LIGHT and DARK are kept', async () => {
    const mk = (init: Record<string, string> = {}): StorageLike => {
      const s = { ...init };
      return {
        async getItem(k) { return Object.prototype.hasOwnProperty.call(s, k) ? s[k] : null; },
        async setItem(k, v) { s[k] = v; },
        async removeItem(k) { delete s[k]; },
      };
    };
    assert.equal(await migrateAndLoadThemePreference(mk()), 'SYSTEM');
    assert.equal(await migrateAndLoadThemePreference(mk({ [THEME_STORAGE_KEY]: 'LIGHT' })), 'LIGHT');
    assert.equal(await migrateAndLoadThemePreference(mk({ [THEME_STORAGE_KEY]: 'DARK' })), 'DARK');
  });

  return { passed, failed };
}
