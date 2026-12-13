import type { OrdersP16Translations } from './ordersP16.en';

export const ORDERS_P16_SW: OrdersP16Translations = {
  // Misimbo ya kukataa oda
  declineReasonITEM_SOLD_OUT: 'chakula kimeisha',
  declineReasonKITCHEN_TOO_BUSY: 'jiko lina shughuli nyingi sana',
  declineReasonCLOSING_SOON: 'wanakaribia kufunga',
  declineReasonOUTSIDE_DELIVERY_AREA: 'eneo lako liko nje ya usafirishaji wao',
  declineReasonCANNOT_FULFIL_NOTE: 'hawakuweza kutimiza maelezo maalum ya oda',
  declineReasonCUSTOMER_REQUEST: 'imeghairiwa kwa ombi lako',
  declineReasonPAYMENT_TIMEOUT: 'muda wa malipo umeisha',
  declineReasonACCEPT_TIMEOUT: 'hawakuthibitisha kwa wakati',
  declineReasonADMIN: 'imeghairiwa na msaada wa MloHub',
  declineReasonOTHER: 'sababu nyingine',

  // Lebo za kukataa kwa wafanyakazi wa jiko
  staffDeclineITEM_SOLD_OUT: 'Chakula kimeisha',
  staffDeclineKITCHEN_TOO_BUSY: 'Jiko lina shughuli nyingi',
  staffDeclineCLOSING_SOON: 'Tunakaribia kufunga',
  staffDeclineOUTSIDE_DELIVERY_AREA: 'Nje ya eneo la usafirishaji',
  staffDeclineCANNOT_FULFIL_NOTE: 'Hatuwezi kutimiza maelezo maalum',
  staffDeclineOTHER: 'Nyingine (andika maelezo)',
  staffDeclineNotePlaceholder: 'Eleza kwa kifupi sababu...',
  staffDeclineNoteRequired: 'Tafadhali andika maelezo mafupi (angalau herufi 3).',
  staffDeclineSelectTitle: 'Kwa nini unakataa oda hii?',

  // Kadi ya kukataliwa kwa mteja na migahawa ya karibu
  orderDeclinedHeadline: '{restaurant} hawakuweza kupokea oda yako: {reason}',
  orderDeclinedRefundPending: 'Marejesho yako ya TZS {amount} yako njiani (kawaida ndani ya dakika 5–30).',
  orderDeclinedRefundConfirmed: 'Marejesho yako ya TZS {amount} yamethibitishwa.',
  orderDeclinedSimilarTitle: 'Agiza chakula kama hicho karibu',
  orderDeclinedSimilarLoading: 'Inatafuta majiko yaliyo wazi karibu...',

  // Kumbusha mgahawa
  remindRestaurantBtn: 'Kumbusha mgahawa',
  remindRestaurantSending: 'Inatuma ukumbusho...',
  remindRestaurantSent: 'Ukumbusho umetumwa kwa {restaurant} ({count}/3).',
  remindRestaurantCooldown: 'Unaweza kukumbusha tena baada ya dakika {minutes}.',
  remindRestaurantLimitReached: 'Umetuma ukumbusho wote 3 kwa oda hii.',
  kitchenRemindedBadge: 'Mteja amekumbusha x{count}',
  kitchenReplyCooking5m: 'Inapikwa, kama dakika 5',
  kitchenReplyReadyNow: 'Tayari, inakuja sasa',
  kitchenReplySmallDelay: 'Samahani, ucheleweshaji mdogo',
  kitchenReplySent: 'Jibu limetumwa kwa mteja.',

  // Piga simu mgahawa na dirisha la muda
  callRestaurantBtn: 'Piga simu mgahawa',
  readyBetweenWindow: 'Tayari kati ya {start} na {end}',
  arrivesBetweenWindow: 'Itafika kati ya {start} na {end}',

  // Vichupo 4 na sehemu za Oda
  tabHomeLabel: 'Nyumbani',
  tabSearchLabel: 'Tafuta',
  ordersSegmentOrders: 'Oda',
  ordersSegmentCustom: 'Maombi maalum',
  ordersSegmentBookings: 'Meza',
  startCustomRequestCta: 'Omba chakula maalum',
  startBookingCta: 'Chagua mgahawa wa kuweka meza',

  // Msingi wa Muundo P2-1 (BannerHost & Galari)
  bannerMoreCount: 'Nyingine {count}',
  bannerShowLess: 'Ficha',
  devGalleryTitle: 'Galari ya Vipengele vya MloHub',
  devGalleryBlocked: 'Galari ya vipengele inapatikana kwenye majaribio pekee.',
};
