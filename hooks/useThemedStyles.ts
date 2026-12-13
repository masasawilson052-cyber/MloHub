import { useMemo } from 'react';
import { useTheme } from '../context/ThemeContext';
import type { ThemeColors } from '../theme/palettes';

/**
 * Memoises a style factory per active theme so StyleSheet.create is never
 * re-run on every render and module-level `let colors` hacks are eliminated.
 */
export function useThemedStyles<T>(
  factory: (colors: ThemeColors, isDark: boolean) => T
): T {
  const { colors, isDark } = useTheme();
  return useMemo(() => factory(colors, isDark), [factory, colors, isDark]);
}
