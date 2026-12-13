export const ORDERS_P16_EN = {
  // Decline reason codes
  declineReasonITEM_SOLD_OUT: 'a dish is sold out',
  declineReasonKITCHEN_TOO_BUSY: 'the kitchen is too busy right now',
  declineReasonCLOSING_SOON: 'they are closing soon',
  declineReasonOUTSIDE_DELIVERY_AREA: 'your address is outside their delivery area',
  declineReasonCANNOT_FULFIL_NOTE: 'they could not fulfil the special instructions',
  declineReasonCUSTOMER_REQUEST: 'cancelled at your request',
  declineReasonPAYMENT_TIMEOUT: 'payment timed out',
  declineReasonACCEPT_TIMEOUT: 'they did not confirm in time',
  declineReasonADMIN: 'cancelled by MloHub support',
  declineReasonOTHER: 'another reason',

  // Staff decline picker labels
  staffDeclineITEM_SOLD_OUT: 'Dish sold out',
  staffDeclineKITCHEN_TOO_BUSY: 'Kitchen too busy',
  staffDeclineCLOSING_SOON: 'Closing soon',
  staffDeclineOUTSIDE_DELIVERY_AREA: 'Outside delivery area',
  staffDeclineCANNOT_FULFIL_NOTE: 'Cannot fulfil special note',
  staffDeclineOTHER: 'Other (add note)',
  staffDeclineNotePlaceholder: 'Briefly explain why...',
  staffDeclineNoteRequired: 'Please enter a short note (at least 3 characters).',
  staffDeclineSelectTitle: 'Why are you declining this order?',

  // Customer decline card & similar nearby alternatives
  orderDeclinedHeadline: "{restaurant} couldn't take your order: {reason}",
  orderDeclinedRefundPending: 'Your TZS {amount} refund is on the way (usually within 5–30 minutes).',
  orderDeclinedRefundConfirmed: 'Your TZS {amount} refund has been confirmed.',
  orderDeclinedSimilarTitle: 'Order something similar nearby',
  orderDeclinedSimilarLoading: 'Finding open kitchens nearby...',

  // Remind the restaurant
  remindRestaurantBtn: 'Remind restaurant',
  remindRestaurantSending: 'Sending reminder...',
  remindRestaurantSent: 'Reminder sent to {restaurant} ({count}/3).',
  remindRestaurantCooldown: 'You can remind again in {minutes} min.',
  remindRestaurantLimitReached: 'You have sent all 3 reminders for this order.',
  kitchenRemindedBadge: 'Customer reminded x{count}',
  kitchenReplyCooking5m: 'Cooking, about 5 minutes',
  kitchenReplyReadyNow: 'Ready, coming now',
  kitchenReplySmallDelay: 'Sorry, small delay',
  kitchenReplySent: 'Reply sent to customer.',

  // Call restaurant & time window
  callRestaurantBtn: 'Call restaurant',
  readyBetweenWindow: 'Ready between {start} and {end}',
  arrivesBetweenWindow: 'Arrives between {start} and {end}',

  // 4-tab navigation & Orders segments
  tabHomeLabel: 'Home',
  tabSearchLabel: 'Search',
  ordersSegmentOrders: 'Orders',
  ordersSegmentCustom: 'Custom requests',
  ordersSegmentBookings: 'Bookings',
  startCustomRequestCta: 'New custom request',
  startBookingCta: 'Browse restaurants to book',

  // P2-1 Design Foundation (BannerHost & Gallery)
  bannerMoreCount: '{count} more',
  bannerShowLess: 'Show less',
  devGalleryTitle: 'MloHub UI Gallery',
  devGalleryBlocked: 'Component gallery is only available on staging and local builds.',
} as const;

export type OrdersP16Translations = Record<keyof typeof ORDERS_P16_EN, string>;
