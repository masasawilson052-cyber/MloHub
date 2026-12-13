import { useEffect, useState } from 'react';
import { AccessibilityInfo, Platform } from 'react-native';

/**
 * Respects OS/browser "Reduce Motion" preference across native and web.
 */
export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState<boolean>(() => {
    if (Platform.OS === 'web' && typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      try {
        return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      } catch {
        return false;
      }
    }
    return false;
  });

  useEffect(() => {
    let active = true;

    if (Platform.OS === 'web' && typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      const mql = window.matchMedia('(prefers-reduced-motion: reduce)');
      const onChange = (e: MediaQueryListEvent) => {
        if (active) setReduced(e.matches);
      };
      setReduced(mql.matches);
      if (typeof mql.addEventListener === 'function') {
        mql.addEventListener('change', onChange);
        return () => {
          active = false;
          mql.removeEventListener('change', onChange);
        };
      }
      return () => {
        active = false;
      };
    }

    AccessibilityInfo.isReduceMotionEnabled()
      .then((val) => {
        if (active) setReduced(Boolean(val));
      })
      .catch(() => {});

    const sub = AccessibilityInfo.addEventListener?.('reduceMotionChanged', (val) => {
      if (active) setReduced(Boolean(val));
    });

    return () => {
      active = false;
      sub?.remove?.();
    };
  }, []);

  return reduced;
}
