import { Order, ReviewAspectType, ReviewTagCode } from '../../types/domain';

export type QuickRatingTagId =
  | 'TASTY'
  | 'HOT'
  | 'WELL_PACKED'
  | 'ON_TIME'
  | 'GOOD_PORTION'
  | 'COLD'
  | 'LATE'
  | 'MISSING_ITEM'
  | 'WRONG_ITEM'
  | 'SMALL_PORTION';

export interface QuickRatingTagOption {
  id: QuickRatingTagId;
  sentiment: 'positive' | 'negative';
  labelEn: string;
  labelSw: string;
  aspectType: ReviewAspectType;
  aspectDeliveryOverride?: ReviewAspectType;
  ratingValue: 1 | 5;
  tagCode: ReviewTagCode;
  tagCodeDeliveryOverride?: ReviewTagCode;
  triggersHelpFlow?: boolean;
}

export const QUICK_RATING_TAGS: QuickRatingTagOption[] = [
  // Positive tags
  {
    id: 'TASTY',
    sentiment: 'positive',
    labelEn: 'Tasty',
    labelSw: 'Tamu',
    aspectType: 'FOOD_QUALITY',
    ratingValue: 5,
    tagCode: 'GREAT_FLAVOR',
  },
  {
    id: 'HOT',
    sentiment: 'positive',
    labelEn: 'Hot',
    labelSw: 'Ya moto',
    aspectType: 'TEMPERATURE',
    ratingValue: 5,
    tagCode: 'FOOD_HOT',
  },
  {
    id: 'WELL_PACKED',
    sentiment: 'positive',
    labelEn: 'Well packed',
    labelSw: 'Imefungwa vizuri',
    aspectType: 'PACKAGING',
    ratingValue: 5,
    tagCode: 'GOOD_PACKAGING',
  },
  {
    id: 'ON_TIME',
    sentiment: 'positive',
    labelEn: 'On time',
    labelSw: 'Kwa wakati',
    aspectType: 'PREPARATION',
    aspectDeliveryOverride: 'RESTAURANT_DELIVERY',
    ratingValue: 5,
    tagCode: 'FAST_PREPARATION',
    tagCodeDeliveryOverride: 'ON_TIME_RESTAURANT_DELIVERY',
  },
  {
    id: 'GOOD_PORTION',
    sentiment: 'positive',
    labelEn: 'Good portion',
    labelSw: 'Kiasi kizuri',
    aspectType: 'PORTION_SIZE',
    ratingValue: 5,
    tagCode: 'GOOD_PORTION',
  },
  // Negative tags
  {
    id: 'COLD',
    sentiment: 'negative',
    labelEn: 'Cold',
    labelSw: 'Imepoa',
    aspectType: 'TEMPERATURE',
    ratingValue: 1,
    tagCode: 'FOOD_COLD',
  },
  {
    id: 'LATE',
    sentiment: 'negative',
    labelEn: 'Late',
    labelSw: 'Imechelewa',
    aspectType: 'PREPARATION',
    aspectDeliveryOverride: 'RESTAURANT_DELIVERY',
    ratingValue: 1,
    tagCode: 'SLOW_PREPARATION',
    tagCodeDeliveryOverride: 'LATE_RESTAURANT_DELIVERY',
  },
  {
    id: 'MISSING_ITEM',
    sentiment: 'negative',
    labelEn: 'Missing item',
    labelSw: 'Kitu kimekosekana',
    aspectType: 'ORDER_ACCURACY',
    ratingValue: 1,
    tagCode: 'MISSING_ITEM',
    triggersHelpFlow: true,
  },
  {
    id: 'WRONG_ITEM',
    sentiment: 'negative',
    labelEn: 'Wrong item',
    labelSw: 'Kitu kibaya',
    aspectType: 'ORDER_ACCURACY',
    ratingValue: 1,
    tagCode: 'INCORRECT_ITEM',
    triggersHelpFlow: true,
  },
  {
    id: 'SMALL_PORTION',
    sentiment: 'negative',
    labelEn: 'Small portion',
    labelSw: 'Kiasi kidogo',
    aspectType: 'PORTION_SIZE',
    ratingValue: 1,
    tagCode: 'SMALL_PORTION',
  },
];

export const RATING_PROMPT_WINDOW_MS = 48 * 60 * 60 * 1000;

/**
 * Maps selected quick rating tags to canonical `p_aspect_ratings` and `p_tags`.
 * Deduplicates per aspect_type (negative wins on conflict so issues aren't masked).
 */
export function mapQuickTagsToReviewPayload(
  selectedTagIds: QuickRatingTagId[],
  fulfillmentType: 'Delivery' | 'Dine-In' | 'Takeaway' = 'Delivery'
): {
  aspectRatings: Array<{ aspect_type: ReviewAspectType; rating_value: number }>;
  tags: ReviewTagCode[];
  shouldOfferHelp: boolean;
} {
  const isDelivery = fulfillmentType === 'Delivery';
  const aspectMap = new Map<ReviewAspectType, number>();
  const tagSet = new Set<ReviewTagCode>();
  let shouldOfferHelp = false;

  for (const tagId of selectedTagIds) {
    const def = QUICK_RATING_TAGS.find((t) => t.id === tagId);
    if (!def) continue;

    const aspect =
      isDelivery && def.aspectDeliveryOverride ? def.aspectDeliveryOverride : def.aspectType;
    const tagCode =
      isDelivery && def.tagCodeDeliveryOverride ? def.tagCodeDeliveryOverride : def.tagCode;

    const existing = aspectMap.get(aspect);
    if (existing === undefined || def.ratingValue < existing) {
      aspectMap.set(aspect, def.ratingValue);
    }

    tagSet.add(tagCode);
    if (def.triggersHelpFlow) {
      shouldOfferHelp = true;
    }
  }

  const aspectRatings = Array.from(aspectMap.entries()).map(([aspect_type, rating_value]) => ({
    aspect_type,
    rating_value,
  }));

  return {
    aspectRatings,
    tags: Array.from(tagSet),
    shouldOfferHelp,
  };
}

export function isOrderWithinRatingPromptWindow(
  order: Pick<Order, 'status' | 'completedAt' | 'updatedAt'>,
  nowMs: number = Date.now()
): boolean {
  if (order.status !== 'COMPLETED') return false;
  const completedIso = order.completedAt || order.updatedAt;
  if (!completedIso) return false;
  const completedMs = new Date(completedIso).getTime();
  if (!Number.isFinite(completedMs)) return false;
  const elapsed = nowMs - completedMs;
  return elapsed >= 0 && elapsed <= RATING_PROMPT_WINDOW_MS;
}

export function findOrderEligibleForRatingPrompt(
  orders: Order[],
  dismissedOrHandledIds: Set<string>,
  nowMs: number = Date.now()
): Order | null {
  const candidates = orders
    .filter((o) => !dismissedOrHandledIds.has(o.id) && isOrderWithinRatingPromptWindow(o, nowMs))
    .sort((a, b) => {
      const timeA = new Date(a.completedAt || a.updatedAt || a.createdAt).getTime();
      const timeB = new Date(b.completedAt || b.updatedAt || b.createdAt).getTime();
      return timeB - timeA;
    });

  return candidates[0] || null;
}

const STORAGE_PREFIX = '@mlohub_rating_prompt_handled:';

export async function loadHandledRatingOrderIds(userId: string): Promise<Set<string>> {
  try {
    const AsyncStorage = (await import('@react-native-async-storage/async-storage')).default;
    const raw = await AsyncStorage.getItem(`${STORAGE_PREFIX}${userId}`);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return new Set(parsed.filter((v) => typeof v === 'string'));
    }
  } catch {
    // ignore storage errors
  }
  return new Set();
}

export async function markRatingOrderHandled(userId: string, orderId: string): Promise<void> {
  try {
    const AsyncStorage = (await import('@react-native-async-storage/async-storage')).default;
    const existing = await loadHandledRatingOrderIds(userId);
    existing.add(orderId);
    // Keep most recent 200 entries to bound storage
    const trimmed = Array.from(existing).slice(-200);
    await AsyncStorage.setItem(`${STORAGE_PREFIX}${userId}`, JSON.stringify(trimmed));
  } catch {
    // ignore storage errors
  }
}
