import { useEffect, useRef, useState } from 'react';
import { DiscoveryRepository } from '../../repositories/discovery.repository';
import { DiscoveryServiceMode } from '../../types/discoveryFeed';
import { SearchSuggestionItem } from '../../types/exploreSearch';

let tipShownInSession = false;

export function hasShownSuggestionTipInSession(): boolean {
  return tipShownInSession;
}

export function markSuggestionTipShownInSession(): void {
  tipShownInSession = true;
}

export function resetSuggestionTipForTests(): void {
  tipShownInSession = false;
}

export interface HighlightParts {
  prefix: string;
  match: string;
  suffix: string;
}

export function splitMatchHighlight(label: string, query: string): HighlightParts {
  const cleanLabel = label || '';
  const cleanQuery = (query || '').trim();
  if (!cleanQuery) {
    return { prefix: cleanLabel, match: '', suffix: '' };
  }
  const idx = cleanLabel.toLowerCase().indexOf(cleanQuery.toLowerCase());
  if (idx < 0) {
    return { prefix: cleanLabel, match: '', suffix: '' };
  }
  return {
    prefix: cleanLabel.slice(0, idx),
    match: cleanLabel.slice(idx, idx + cleanQuery.length),
    suffix: cleanLabel.slice(idx + cleanQuery.length),
  };
}

export interface UseSuggestionsParams {
  query: string;
  latitude?: number | null;
  longitude?: number | null;
  service?: DiscoveryServiceMode;
  enabled?: boolean;
  debounceMs?: number;
}

export function useSuggestions({
  query,
  latitude,
  longitude,
  service = 'DELIVERY',
  enabled = true,
  debounceMs = 200,
}: UseSuggestionsParams) {
  const [suggestions, setSuggestions] = useState<SearchSuggestionItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [showFooterTip, setShowFooterTip] = useState(false);
  const requestSeqRef = useRef(0);

  useEffect(() => {
    const trimmed = query.trim();
    if (!enabled || trimmed.length < 2) {
      requestSeqRef.current += 1;
      setSuggestions([]);
      setLoading(false);
      return;
    }

    const seq = ++requestSeqRef.current;
    setLoading(true);

    const timer = setTimeout(() => {
      DiscoveryRepository.suggestSearch(trimmed, latitude, longitude, service, 8)
        .then((rows) => {
          if (requestSeqRef.current !== seq) return;
          setSuggestions(rows);
          if (rows.length > 0 && !tipShownInSession) {
            tipShownInSession = true;
            setShowFooterTip(true);
          }
        })
        .catch(() => {
          if (requestSeqRef.current !== seq) return;
          setSuggestions([]);
        })
        .finally(() => {
          if (requestSeqRef.current === seq) {
            setLoading(false);
          }
        });
    }, debounceMs);

    return () => {
      clearTimeout(timer);
    };
  }, [query, latitude, longitude, service, enabled, debounceMs]);

  return { suggestions, loading, showFooterTip };
}
