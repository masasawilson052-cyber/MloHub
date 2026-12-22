import { useEffect, useState } from 'react';

export function useBrandedLoaderDelay(isLoading: boolean, hasData: boolean) {
  const [showBrandedLoader, setShowBrandedLoader] = useState(false);
  const [brandedTimedOut, setBrandedTimedOut] = useState(false);

  useEffect(() => {
    if (!isLoading || hasData || brandedTimedOut) {
      setShowBrandedLoader(false);
      return;
    }
    const timer = setTimeout(() => setShowBrandedLoader(true), 400);
    return () => clearTimeout(timer);
  }, [isLoading, hasData, brandedTimedOut]);

  return {
    shouldShowBrandedLoader: showBrandedLoader && !brandedTimedOut && isLoading && !hasData,
    onBrandedTimeout: () => setBrandedTimedOut(true),
  };
}
