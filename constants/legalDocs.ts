export const PRIVACY_POLICY_VERSION = '2026-12-v1';
export const TERMS_VERSION = '2026-12-v1';
export const MERCHANT_AGREEMENT_VERSION = '2026-12-v1';

export interface LegalSection {
  headingEn: string;
  headingSw: string;
  bodyEn: string;
  bodySw: string;
}

export const PRIVACY_DRAFT_NOTICE = {
  en: 'DRAFT POLICY (v2026-12-draft-v1) — To be reviewed by an advocate registered in Tanzania before public launch.',
  sw: 'RASIMU YA SERA (v2026-12-draft-v1) — Itapitiwa na wakili aliyesajiliwa Tanzania kabla ya uzinduzi rasmi.',
};

export const PRIVACY_SECTIONS: LegalSection[] = [
  {
    headingEn: '1. Data Controller & Law (Tanzania PDPA 2022)',
    headingSw: '1. Msimamizi wa Data na Sheria (PDPA 2022)',
    bodyEn:
      'MloHub collects and processes personal data in accordance with the Tanzania Personal Data Protection Act, 2022 (PDPA) and Personal Data Protection Commission (PDPC) regulations.',
    bodySw:
      'MloHub hukusanya na kuchakata taarifa binafsi kwa mujibu wa Sheria ya Ulinzi wa Taarifa Binafsi ya Tanzania ya mwaka 2022 (PDPA) na kanuni za Tume ya Ulinzi wa Taarifa Binafsi (PDPC).',
  },
  {
    headingEn: '2. Information We Collect',
    headingSw: '2. Taarifa Tunazokusanya',
    bodyEn:
      'We collect your name, phone number, email, delivery addresses, order history, and payment transaction references. We never store mobile-money PINs or card security codes.',
    bodySw:
      'Tunakusanya jina lako, namba ya simu, barua pepe, anwani za uwasilishaji, historia ya oda na kumbukumbu za malipo. Hatuhifadhi kamwe namba za siri (PIN) za pesa kwa simu.',
  },
  {
    headingEn: '3. Retention & Automatic Deletion',
    headingSw: '3. Muda wa Kuhifadhi na Ufutaji wa Kiotomatiki',
    bodyEn:
      'OTP verification codes are purged after 7 days, diagnostic error logs after 30 days, and inactive push subscriptions after 180 days. Order and payment ledger records are retained as required by Tanzania tax and commercial law.',
    bodySw:
      'Namba za uthibitisho (OTP) hufutwa baada ya siku 7, kumbukumbu za hitilafu baada ya siku 30, na usajili wa arifa usiotumika baada ya siku 180. Kumbukumbu za oda na malipo huhifadhiwa kwa mujibu wa sheria za kodi na biashara za Tanzania.',
  },
  {
    headingEn: '4. Your Rights (Download & Delete)',
    headingSw: '4. Haki Zako (Pakua na Futa)',
    bodyEn:
      'You may download a machine-readable JSON copy of your personal data or delete your account directly from Profile > Privacy & Data Protection. Account deletion anonymises your name, phone, email, and saved addresses while keeping anonymised order and accounting records required by law.',
    bodySw:
      'Unaweza kupakua nakala ya taarifa zako (JSON) au kufuta akaunti yako moja kwa moja kwenye Wasifu > Faragha na Ulinzi wa Data. Kufuta akaunti huficha jina, simu, barua pepe na anwani zako huku kumbukumbu za kifedha zisizo na utambulisho zikibaki kisheria.',
  },
];

export const TERMS_SECTIONS: LegalSection[] = [
  {
    headingEn: '1. Platform Role',
    headingSw: '1. Jukumu la Jukwaa la MloHub',
    bodyEn:
      'MloHub connects customers with verified independent restaurants and mama lishe kitchens in Tanzania. Restaurants are responsible for food preparation, hygiene, pricing accuracy, and fulfilment.',
    bodySw:
      'MloHub huwaunganisha wateja na migahawa huru na mama lishe waliothibitishwa nchini Tanzania. Migahawa inawajibika kwa utayarishaji wa chakula, usafi, usahihi wa bei na uwasilishaji.',
  },
  {
    headingEn: '2. Orders, Payments & Automatic Refunds',
    headingSw: '2. Oda, Malipo na Marejesho ya Kiotomatiki',
    bodyEn:
      'Paid orders that a restaurant fails to confirm within the acceptance deadline are automatically cancelled and refunded in full through the original mobile-money provider.',
    bodySw:
      'Oda zilizolipiwa ambazo mgahawa hautazithibitisha ndani ya muda uliowekwa hufutwa kiotomatiki na fedha hurejeshwa kikamilifu kupitia mtandao uliotumika kulipa.',
  },
  {
    headingEn: '3. Acceptable Use & Account Security',
    headingSw: '3. Matumizi Sahihi na Usalama wa Akaunti',
    bodyEn:
      'Automated scraping, abusive OTP/order flooding, fake reviews, or impersonating another business are strictly prohibited and may lead to suspension.',
    bodySw:
      'Matumizi mabaya ya OTP, oda bandia, tathmini za uongo au kuiga biashara ya mtu mwingine ni marufuku na yanaweza kusababisha kufungiwa kwa akaunti.',
  },
];

export const MERCHANT_AGREEMENT_SECTIONS: LegalSection[] = [
  {
    headingEn: '1. Commission Rates',
    headingSw: '1. Viwango vya Kamisheni',
    bodyEn:
      'MloHub charges 8% commission on delivery orders and 5% commission on takeaway/pickup orders (plus applicable statutory VAT where registered).',
    bodySw:
      'MloHub hutoza kamisheni ya 8% kwa oda za usafirishaji na 5% kwa oda za kuchukua dukani (pamoja na VAT husika pale inapohitajika kisheria).',
  },
  {
    headingEn: '2. Refunds & Unaccepted Orders',
    headingSw: '2. Marejesho na Oda Zisizokubaliwa',
    bodyEn:
      'Orders declined by the restaurant or auto-cancelled after the acceptance timeout are refunded in full to the customer without payout to the restaurant.',
    bodySw:
      'Oda zinazokataliwa na mgahawa au zinazofutwa kiotomatiki baada ya muda wa kukubali kuisha hurejeshwa kikamilifu kwa mteja bila malipo kwa mgahawa.',
  },
  {
    headingEn: '3. Payouts & Settlement',
    headingSw: '3. Malipo ya Migahawa',
    bodyEn:
      'Net payouts are settled to the restaurant owner-verified payout destination after commission and adjustments, subject to maker-checker approval and daily limits.',
    bodySw:
      'Malipo halisi hutumwa kwenye akaunti iliyothibitishwa na mmiliki wa mgahawa baada ya makato ya kamisheni na marekebisho, kwa uthibitisho wa usalama.',
  },
  {
    headingEn: '4. Data Protection (Tanzania PDPA 2022)',
    headingSw: '4. Ulinzi wa Data (PDPA 2022)',
    bodyEn:
      'Restaurants receive customer delivery details solely to fulfil active orders and must not copy, export, or use customer phone numbers for unsolicited marketing.',
    bodySw:
      'Migahawa hupokea taarifa za uwasilishaji za mteja kwa ajili ya kukamilisha oda husika pekee na hairuhusiwi kunakili au kutumia namba za wateja kwa matangazo.',
  },
];
