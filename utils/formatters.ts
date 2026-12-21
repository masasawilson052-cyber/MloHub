/**
 * ============================================================================
 * MLOHUB FORMATTERS & DISCOVERY UTILITIES
 * ============================================================================
 */

import { FreshnessTier } from '../types/discovery';

/**
 * Formats a Tanzanian Shillings numerical value into standard currency display.
 * Examples:
 *   formatTzs(11000) -> "TZS 11,000"
 *   formatTzs(9500)  -> "TZS 9,500"
 */
export function formatTzs(amount: number | undefined | null): string {
  if (amount === undefined || amount === null || isNaN(amount)) {
    return 'TZS 0';
  }
  const integerVal = Math.round(amount);
  const formattedNumber = integerVal.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `TZS ${formattedNumber}`;
}

export function assertIntegerTzs(amount: number): number {
  if (typeof amount !== 'number' || !Number.isFinite(amount) || !Number.isInteger(amount)) {
    throw new Error(`TZS amount must be a finite integer, received: ${String(amount)}`);
  }
  return amount;
}

export function formatStrictTzs(amountTzs: number): string {
  return formatTzs(assertIntegerTzs(amountTzs));
}

/**
 * Formats distance in kilometers to user-friendly units.
 * Examples:
 *   formatDistance(0.35) -> "350 m"
 *   formatDistance(0.8)  -> "800 m"
 *   formatDistance(1.3)  -> "1.3 km"
 *   formatDistance(5.2)  -> "5.2 km"
 */
export function formatDistance(distanceKm: number | undefined | null): string {
  if (distanceKm === undefined || distanceKm === null || isNaN(distanceKm) || distanceKm < 0) {
    return 'Nearby';
  }

  if (distanceKm < 1.0) {
    const meters = Math.round(distanceKm * 1000);
    return `${meters} m`;
  }

  return `${distanceKm.toFixed(1)} km`;
}

export interface FreshnessCalculation {
  score: number;
  tier: FreshnessTier;
  label: string;
  hoursAgo: number;
}

/**
 * Calculates menu & price verification freshness tier, score (0–100), and human label.
 */
export function calculateFreshnessScore(dateString: string | undefined | null): FreshnessCalculation {
  if (!dateString) {
    return {
      score: 20,
      tier: 'UNKNOWN',
      label: 'Not recently verified',
      hoursAgo: 9999,
    };
  }

  const timestamp = new Date(dateString).getTime();
  if (isNaN(timestamp) || timestamp <= 0) {
    return {
      score: 20,
      tier: 'UNKNOWN',
      label: 'Not recently verified',
      hoursAgo: 9999,
    };
  }

  const now = Date.now();
  const diffMs = Math.max(0, now - timestamp);
  const hoursAgo = Math.floor(diffMs / (1000 * 60 * 60));

  if (hoursAgo <= 1) {
    return {
      score: 100,
      tier: 'FRESH',
      label: 'Verified just now',
      hoursAgo,
    };
  }

  if (hoursAgo <= 24) {
    return {
      score: 95,
      tier: 'FRESH',
      label: hoursAgo === 1 ? 'Verified 1h ago' : `Verified ${hoursAgo}h ago`,
      hoursAgo,
    };
  }

  if (hoursAgo <= 48) {
    return {
      score: 80,
      tier: 'RECENT',
      label: 'Verified yesterday',
      hoursAgo,
    };
  }

  if (hoursAgo <= 72) {
    return {
      score: 75,
      tier: 'RECENT',
      label: 'Updated 2 days ago',
      hoursAgo,
    };
  }

  if (hoursAgo <= 168) {
    const days = Math.floor(hoursAgo / 24);
    return {
      score: 55,
      tier: 'AGING',
      label: `Updated ${days} days ago`,
      hoursAgo,
    };
  }

  return {
    score: 25,
    tier: 'STALE',
    label: 'Price may be outdated',
    hoursAgo,
  };
}

/**
 * Returns badge styling colors and icon for a freshness tier.
 */
export function formatFreshnessBadge(tier: FreshnessTier): {
  backgroundColor: string;
  textColor: string;
  borderColor: string;
  icon: string;
} {
  switch (tier) {
    case 'FRESH':
      return {
        backgroundColor: '#ecfdf5',
        textColor: '#047857',
        borderColor: '#a7f3d0',
        icon: '✓',
      };
    case 'RECENT':
      return {
        backgroundColor: '#eff6ff',
        textColor: '#1d4ed8',
        borderColor: '#bfdbfe',
        icon: '⏱',
      };
    case 'AGING':
      return {
        backgroundColor: '#fffbeb',
        textColor: '#b45309',
        borderColor: '#fde68a',
        icon: 'ℹ',
      };
    case 'STALE':
      return {
        backgroundColor: '#fef2f2',
        textColor: '#b91c1c',
        borderColor: '#fecaca',
        icon: '⚠',
      };
    case 'UNKNOWN':
    default:
      return {
        backgroundColor: '#f3f4f6',
        textColor: '#4b5563',
        borderColor: '#e5e7eb',
        icon: '•',
      };
  }
}

