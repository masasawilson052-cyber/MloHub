export interface AnalyticsEventCatalogEntry {
  eventName: string;
  source: 'CLIENT' | 'SERVER';
  allowedProps: readonly string[];
  descriptionEn: string;
  descriptionSw: string;
}

export const CLIENT_ANALYTICS_EVENTS: readonly AnalyticsEventCatalogEntry[] = [
  {
    eventName: 'app_open',
    source: 'CLIENT',
    allowedProps: [],
    descriptionEn: 'App opened by user',
    descriptionSw: 'Mtumiaji amefungua app',
  },
  {
    eventName: 'home_view',
    source: 'CLIENT',
    allowedProps: [],
    descriptionEn: 'Customer viewed home discovery screen',
    descriptionSw: 'Mteja ametazama ukurasa wa mwanzo',
  },
  {
    eventName: 'search',
    source: 'CLIENT',
    allowedProps: ['query', 'result_count'],
    descriptionEn: 'Customer searched for food or restaurants',
    descriptionSw: 'Mteja ametafuta chakula au mgahawa',
  },
  {
    eventName: 'search_no_results',
    source: 'CLIENT',
    allowedProps: ['query'],
    descriptionEn: 'Customer search returned zero results',
    descriptionSw: 'Utafutaji haukupata matokeo',
  },
  {
    eventName: 'restaurant_view',
    source: 'CLIENT',
    allowedProps: ['restaurant_id'],
    descriptionEn: 'Customer opened a restaurant page',
    descriptionSw: 'Mteja amefungua ukurasa wa mgahawa',
  },
  {
    eventName: 'dish_view',
    source: 'CLIENT',
    allowedProps: ['restaurant_id', 'menu_item_id'],
    descriptionEn: 'Customer viewed a dish detail',
    descriptionSw: 'Mteja ametazama maelezo ya chakula',
  },
  {
    eventName: 'add_to_cart',
    source: 'CLIENT',
    allowedProps: ['restaurant_id', 'menu_item_id', 'quantity'],
    descriptionEn: 'Customer added a dish to cart',
    descriptionSw: 'Mteja ameongeza chakula kwenye kikapu',
  },
  {
    eventName: 'cart_view',
    source: 'CLIENT',
    allowedProps: ['restaurant_id', 'item_count'],
    descriptionEn: 'Customer opened the cart drawer',
    descriptionSw: 'Mteja amefungua kikapu',
  },
  {
    eventName: 'checkout_start',
    source: 'CLIENT',
    allowedProps: ['restaurant_id', 'fulfillment_type'],
    descriptionEn: 'Customer opened checkout review modal',
    descriptionSw: 'Mteja ameanza hatua ya malipo',
  },
  {
    eventName: 'payment_method_selected',
    source: 'CLIENT',
    allowedProps: ['method_code'],
    descriptionEn: 'Customer selected a payment method',
    descriptionSw: 'Mteja amechagua njia ya malipo',
  },
  {
    eventName: 'order_submit',
    source: 'CLIENT',
    allowedProps: ['restaurant_id', 'fulfillment_type', 'method_code', 'idempotency_key', 'flags'],
    descriptionEn: 'Customer submitted order placement',
    descriptionSw: 'Mteja ametuma oda',
  },
  {
    eventName: 'order_submit_failed',
    source: 'CLIENT',
    allowedProps: ['error_code', 'flags'],
    descriptionEn: 'Order submission failed on client',
    descriptionSw: 'Utumaji wa oda umeshindikana',
  },
  {
    eventName: 'offer_applied',
    source: 'CLIENT',
    allowedProps: ['promotion_code', 'discount_tzs'],
    descriptionEn: 'Promo code or offer applied in cart/checkout',
    descriptionSw: 'Ofa au kuponi imetumika',
  },
  {
    eventName: 'referral_share',
    source: 'CLIENT',
    allowedProps: ['channel'],
    descriptionEn: 'Customer shared referral code',
    descriptionSw: 'Mteja ameshiriki namba ya rufaa',
  },
  {
    eventName: 'push_open',
    source: 'CLIENT',
    allowedProps: ['event_type'],
    descriptionEn: 'User opened app from push notification',
    descriptionSw: 'Mtumiaji amefungua arifa ya push',
  },
  {
    eventName: 'web_vital',
    source: 'CLIENT',
    allowedProps: ['name', 'value', 'rating'],
    descriptionEn: 'Web Core Web Vitals metric',
    descriptionSw: 'Kipimo cha kasi ya wavuti',
  },
] as const;

export const CLIENT_EVENT_MAP: Record<string, readonly string[]> = Object.fromEntries(
  CLIENT_ANALYTICS_EVENTS.map((e) => [e.eventName, e.allowedProps])
);
