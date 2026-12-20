export interface SupportMacro {
  id: string;
  category: 'DELIVERY' | 'QUALITY' | 'PAYMENTS' | 'ORDERS' | 'PROMOS' | 'FISCAL' | 'ACCOUNT';
  titleEn: string;
  titleSw: string;
  bodyEn: string;
  bodySw: string;
  firstResponseTargetMinutes: number;
}

export const SUPPORT_FIRST_RESPONSE_TARGET_MINUTES = 5;

export const SUPPORT_MACROS: SupportMacro[] = [
  {
    id: 'late_order',
    category: 'DELIVERY',
    titleEn: 'Late order update',
    titleSw: 'Oda imechelewa',
    bodyEn: 'Sorry for the delay. We have contacted the kitchen and your order is being prioritized.',
    bodySw: 'Samahani kwa kuchelewa. Tumewasiliana na jiko na oda yako inapewa kipaumbele.',
    firstResponseTargetMinutes: 5,
  },
  {
    id: 'missing_item',
    category: 'QUALITY',
    titleEn: 'Missing item in order',
    titleSw: 'Kuna bidhaa imepungua',
    bodyEn: 'Sorry an item was missing. We have logged a partial refund or replacement for your order.',
    bodySw: 'Samahani bidhaa moja haikuwepo. Tumeanzisha marejesho ya sehemu au mbadala.',
    firstResponseTargetMinutes: 5,
  },
  {
    id: 'refund_status',
    category: 'PAYMENTS',
    titleEn: 'Refund status update',
    titleSw: 'Hali ya marejesho ya pesa',
    bodyEn: 'Your refund has been initiated and typically reflects on your mobile wallet within 24 hours.',
    bodySw: 'Marejesho yako yameanzishwa na hufika kwenye pochi yako ndani ya saa 24.',
    firstResponseTargetMinutes: 5,
  },
  {
    id: 'wrong_address',
    category: 'DELIVERY',
    titleEn: 'Wrong delivery address',
    titleSw: 'Anuani isiyo sahihi',
    bodyEn: 'Please share your exact landmark or pin so we can update the rider immediately.',
    bodySw: 'Tafadhali tuma alama ya karibu au pini sahihi ili tumjulishe dereva mara moja.',
    firstResponseTargetMinutes: 5,
  },
  {
    id: 'payment_pending',
    category: 'PAYMENTS',
    titleEn: 'Payment pending / USSD',
    titleSw: 'Malipo bado yanasubiri',
    bodyEn: 'If you already approved the USSD prompt, wait 60 seconds and tap Verify Status.',
    bodySw: 'Kama tayari umethibitisha USSD, subiri sekunde 60 kisha bonyeza Hakiki Malipo.',
    firstResponseTargetMinutes: 5,
  },
  {
    id: 'restaurant_closed',
    category: 'ORDERS',
    titleEn: 'Restaurant closed early',
    titleSw: 'Mgahawa umefunga mapema',
    bodyEn: 'This kitchen closed before accepting your order. A full refund is being processed.',
    bodySw: 'Jiko hili lilifunga kabla ya kukubali oda yako. Marejesho kamili yanashughulikiwa.',
    firstResponseTargetMinutes: 5,
  },
  {
    id: 'cold_food',
    category: 'QUALITY',
    titleEn: 'Food arrived cold',
    titleSw: 'Chakula kimefika kikiwa baridi',
    bodyEn: 'We apologize for the food temperature. We have escalated this to the kitchen manager.',
    bodySw: 'Tunaomba radhi kwa hali ya chakula. Tumelifikisha hili kwa meneja wa jiko.',
    firstResponseTargetMinutes: 5,
  },
  {
    id: 'wrong_item',
    category: 'QUALITY',
    titleEn: 'Wrong item delivered',
    titleSw: 'Bidhaa isiyo sahihi',
    bodyEn: 'Sorry you received the wrong dish. Please share a quick photo so we can resolve it fast.',
    bodySw: 'Samahani umepokea chakula tofauti. Tuma picha fupi ili turekebishe haraka.',
    firstResponseTargetMinutes: 5,
  },
  {
    id: 'cancel_request',
    category: 'ORDERS',
    titleEn: 'Order cancellation request',
    titleSw: 'Ombi la kufuta oda',
    bodyEn: 'Orders can be cancelled before kitchen acceptance. Let us check your order stage now.',
    bodySw: 'Oda inaweza kufutwa kabla jiko halijaikubali. Tunaangalia hatua ya oda yako sasa.',
    firstResponseTargetMinutes: 5,
  },
  {
    id: 'rider_unreachable',
    category: 'DELIVERY',
    titleEn: 'Rider unreachable',
    titleSw: 'Dereva hapatikani',
    bodyEn: 'We are calling the restaurant delivery contact now and will update you within 3 minutes.',
    bodySw: 'Tunampigia msimamizi wa usafiri wa mgahawa sasa na tutakujibu ndani ya dakika 3.',
    firstResponseTargetMinutes: 5,
  },
  {
    id: 'promo_code_issue',
    category: 'PROMOS',
    titleEn: 'Promo / referral code issue',
    titleSw: 'Tatizo la kodi ya ofa',
    bodyEn: 'Promo vouchers apply automatically when minimum spend and expiry conditions are met.',
    bodySw: 'Vocha za ofa hutumika moja kwa moja vigezo vya kiwango cha chini vikikamilika.',
    firstResponseTargetMinutes: 5,
  },
  {
    id: 'duplicate_charge',
    category: 'PAYMENTS',
    titleEn: 'Duplicate payment check',
    titleSw: 'Malipo yamekatwa mara mbili',
    bodyEn: 'Please share both transaction references; any duplicate capture is refunded automatically.',
    bodySw: 'Tafadhali tuma namba zote mbili za muamala; malipo ya ziada hurejeshwa.',
    firstResponseTargetMinutes: 5,
  },
  {
    id: 'allergy_note',
    category: 'QUALITY',
    titleEn: 'Special instructions missed',
    titleSw: 'Maelekezo maalum hayakufuatwa',
    bodyEn: 'Sorry your preparation note was missed. We have flagged this with the kitchen.',
    bodySw: 'Samahani maelekezo yako maalum hayakufuatwa. Tumeliripoti kwa jiko.',
    firstResponseTargetMinutes: 5,
  },
  {
    id: 'tra_receipt',
    category: 'FISCAL',
    titleEn: 'TRA receipt request',
    titleSw: 'Ombi la risiti ya TRA',
    bodyEn: 'Your TRA verification code and receipt link are available inside your Order Details page.',
    bodySw: 'Namba yako ya uthibitisho wa TRA na kiungo cha risiti vipo ndani ya Oda Yako.',
    firstResponseTargetMinutes: 5,
  },
  {
    id: 'account_access',
    category: 'ACCOUNT',
    titleEn: 'OTP / login assistance',
    titleSw: 'Msaada wa kuingia / OTP',
    bodyEn: 'Ensure your phone number starts with +255 or 07/06 and request a fresh OTP after 60s.',
    bodySw: 'Hakikisha namba yako ni ya Tanzania na omba OTP mpya baada ya sekunde 60.',
    firstResponseTargetMinutes: 5,
  },
];
