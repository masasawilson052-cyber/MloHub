import { RestaurantPageCategory, RestaurantPageData, RestaurantPageMostOrderedDish } from '../../types/restaurantPage';
import { DiscoveryServiceMode } from '../../types/discoveryFeed';
import { formatOpensAtEat } from '../../repositories/discoveryFeed.repository';

export interface RestaurantAddGuard {
  openNow: boolean;
  isPaused: boolean;
  isAvailable: boolean;
  isSoldOutToday: boolean;
  service: DiscoveryServiceMode;
  canDeliver: boolean;
}

export type AddGuardReason = 'PAUSED' | 'CLOSED' | 'SOLD_OUT' | 'UNAVAILABLE' | 'TOO_FAR';

export function canAddDishFromRestaurant(
  guard: RestaurantAddGuard
): { allowed: boolean; reason?: AddGuardReason } {
  if (guard.isPaused) return { allowed: false, reason: 'PAUSED' };
  if (!guard.openNow) return { allowed: false, reason: 'CLOSED' };
  if (guard.isSoldOutToday) return { allowed: false, reason: 'SOLD_OUT' };
  if (!guard.isAvailable) return { allowed: false, reason: 'UNAVAILABLE' };
  if (guard.service === 'DELIVERY' && !guard.canDeliver) {
    return { allowed: false, reason: 'TOO_FAR' };
  }
  return { allowed: true };
}

export interface RestaurantStatusLineResult {
  text: string;
  tone: 'success' | 'warning' | 'danger';
}

function isTomorrowInEat(nextOpenAtIso: string): boolean {
  const target = new Date(nextOpenAtIso);
  if (Number.isNaN(target.getTime())) return false;
  const nowEat = new Date(Date.now() + 3 * 60 * 60 * 1000);
  const targetEat = new Date(target.getTime() + 3 * 60 * 60 * 1000);
  return (
    targetEat.getUTCFullYear() !== nowEat.getUTCFullYear() ||
    targetEat.getUTCMonth() !== nowEat.getUTCMonth() ||
    targetEat.getUTCDate() !== nowEat.getUTCDate()
  );
}

export function buildRestaurantStatusLine(
  hours: RestaurantPageData['hours'],
  operationalMode: string | undefined,
  t: (_key: any) => string
): RestaurantStatusLineResult {
  if (hours.isPaused || operationalMode === 'PAUSED') {
    return { text: t('restPageStatusPaused'), tone: 'danger' };
  }
  if (!hours.openNow) {
    const timeStr = formatOpensAtEat(hours.nextOpenAt);
    if (timeStr && hours.nextOpenAt && isTomorrowInEat(hours.nextOpenAt)) {
      return {
        text: t('restPageStatusClosedOpensTomorrow').replace('{time}', timeStr),
        tone: 'danger',
      };
    }
    if (timeStr) {
      return {
        text: t('restPageStatusClosedOpensToday').replace('{time}', timeStr),
        tone: 'danger',
      };
    }
    return { text: t('restPageClosed'), tone: 'danger' };
  }
  if (hours.isBusy || operationalMode === 'BUSY') {
    return { text: t('restPageStatusOpenBusy'), tone: 'warning' };
  }
  const closesAt = hours.today?.closesAt;
  if (closesAt) {
    return {
      text: t('restPageStatusOpenCloses').replace('{time}', closesAt),
      tone: 'success',
    };
  }
  return { text: t('restPageOpenNow'), tone: 'success' };
}

export function buildRestaurantTabPills(
  mostOrdered: RestaurantPageMostOrderedDish[] | undefined,
  categories: RestaurantPageCategory[],
  language: 'en' | 'sw',
  mostOrderedLabel: string
): string[] {
  const pills: string[] = [];
  if (Array.isArray(mostOrdered) && mostOrdered.length > 0) {
    pills.push(mostOrderedLabel);
  }
  for (const cat of categories) {
    const label = language === 'sw' && cat.nameSw ? cat.nameSw : cat.nameEn;
    if (label && label !== 'All' && !pills.includes(label)) {
      pills.push(label);
    }
  }
  return pills;
}

const DAY_LABELS_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DAY_LABELS_SW = ['Jpi', 'Jtt', 'Jnn', 'Jtn', 'Alh', 'Ijm', 'Jms'];
const DAY_LABELS_BY_LANG: Record<string, string[]> = { sw: DAY_LABELS_SW, en: DAY_LABELS_EN };

export function getShortWeekdayLabel(dayOfWeek: number, language: string): string {
  const list = DAY_LABELS_BY_LANG[language] ?? DAY_LABELS_EN;
  return list[dayOfWeek] ?? '';
}
