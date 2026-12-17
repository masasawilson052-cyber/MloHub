import { useEffect, useMemo, useState } from 'react';
import { DiscoveryFeedRepository } from '../repositories/discoveryFeed.repository';
import { ActiveBranchOffer } from '../types/discoveryFeed';

export function useActiveBranchOffers(branchIds: string[]): Record<string, ActiveBranchOffer[]> {
  const [offers, setOffers] = useState<ActiveBranchOffer[]>([]);
  const key = useMemo(() => {
    const uniq = Array.from(new Set(branchIds.filter(Boolean))).sort();
    return uniq.join(',');
  }, [branchIds]);

  useEffect(() => {
    let active = true;
    if (!key) {
      setOffers([]);
      return;
    }
    const ids = key.split(',');
    DiscoveryFeedRepository.getActiveOffersForBranches(ids)
      .then((rows) => {
        if (active) setOffers(rows);
      })
      .catch(() => {
        if (active) setOffers([]);
      });
    return () => {
      active = false;
    };
  }, [key]);

  return useMemo(() => {
    const map: Record<string, ActiveBranchOffer[]> = {};
    for (const o of offers) {
      if (!map[o.branchId]) map[o.branchId] = [];
      map[o.branchId].push(o);
    }
    return map;
  }, [offers]);
}
