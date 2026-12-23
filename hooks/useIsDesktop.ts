import { useEffect, useState } from 'react';
import { Platform, useWindowDimensions } from 'react-native';
import { DESKTOP_MIN_WIDTH } from '../constants/layout';

export function useIsDesktop(): boolean {
  const { width } = useWindowDimensions();
  const [hydrated, setHydrated] = useState(Platform.OS !== 'web');

  useEffect(() => {
    setHydrated(true);
  }, []);

  return hydrated && width >= DESKTOP_MIN_WIDTH;
}
