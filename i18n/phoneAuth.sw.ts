import type { PhoneAuthTranslations } from './phoneAuth.en';

export const PHONE_AUTH_SW: PhoneAuthTranslations = {
  // Hatua 1 — Namba ya simu
  phoneAuthStep1Title: 'Weka namba yako ya simu',
  phoneAuthStep1Subtitle: 'Tutakutumia nambari ya kuthibitisha yenye tarakimu 6 kwa SMS ili kuingia au kufungua akaunti.',
  phoneAuthPhoneLabel: 'Namba ya simu ya Tanzania',
  phoneAuthPhonePlaceholder: '0754 123 456',
  phoneAuthPhoneHint: 'Inakubali 07..., 06..., au 255...',
  phoneAuthPhoneInvalid: 'Weka namba sahihi ya simu ya Tanzania (mfano: 0754 123 456).',
  phoneAuthSendCode: 'Tuma msimbo',
  phoneAuthSendingCode: 'Inatuma msimbo...',
  phoneAuthUseEmailInstead: 'Tumia barua pepe badala yake',
  phoneAuthUsePhoneInstead: 'Tumia namba ya simu badala yake',
  phoneAuthStepIndicator: 'Hatua {step} kati ya {total}',

  // Mgongano wa akaunti ya barua pepe
  phoneAuthEmailConflictTitle: 'Namba hii inatumika kwenye akaunti ya barua pepe',
  phoneAuthEmailConflictBody:
    'Tumepata akaunti ya barua pepe yenye namba hii. Ingia kwa barua pepe kwanza kisha unganisha namba hii ili usitengeneze akaunti mbili.',
  phoneAuthSignInEmailToLink: 'Ingia kwa barua pepe, kisha unganisha simu hii',

  // Hatua 2 — Msimbo wa tarakimu 6
  phoneAuthStep2Title: 'Weka msimbo wa tarakimu 6',
  phoneAuthStep2Subtitle: 'Tumetuma msimbo kwenda {phone}',
  phoneAuthCodeLabel: 'Msimbo wa kuthibitisha',
  phoneAuthCodePlaceholder: '123456',
  phoneAuthCodeInvalid: 'Weka msimbo wa tarakimu 6 uliotumwa kwenye simu yako.',
  phoneAuthVerifyBtn: 'Thibitisha na endelea',
  phoneAuthVerifyingBtn: 'Inathibitisha...',
  phoneAuthResendIn: 'Tuma tena baada ya sekunde {seconds}',
  phoneAuthResendNow: 'Tuma msimbo tena',
  phoneAuthChangeNumber: 'Badilisha namba',
  phoneAuthCodeResent: 'Msimbo mpya umetumwa.',
  phoneAuthRateLimited: 'Umeomba misimbo mingi sana. Tafadhali subiri saa moja kisha ujaribu tena.',
  phoneAuthInvalidCode: 'Msimbo huo si sahihi au umeisha muda wake. Jaribu tena.',

  // Hatua 3 — Wasifu wa mtumiaji mpya
  phoneAuthStep3Title: 'Tuambie jina lako',
  phoneAuthStep3Subtitle: 'Hatua moja ya mwisho ili migahawa ijue nani anaagiza.',
  phoneAuthNameLabel: 'Jina lako',
  phoneAuthNamePlaceholder: 'mfano: Amina Hassan',
  phoneAuthNameRequired: 'Tafadhali weka jina lako (angalau herufi 2).',
  phoneAuthEmailOptionalLabel: 'Barua pepe (si lazima)',
  phoneAuthEmailOptionalPlaceholder: 'amina@mfano.com',
  phoneAuthEmailInvalid: 'Weka barua pepe sahihi au acha wazi.',
  phoneAuthFinishBtn: 'Maliza na endelea',
  phoneAuthSavingProfile: 'Inahifadhi...',

  // Unganisha simu kwa akaunti za barua pepe na uthibitisho wa malipo
  phoneLinkTitle: 'Thibitisha namba yako ya simu',
  phoneLinkSubtitle: 'Ongeza na uthibitishe namba yako ya simu mara moja ili upate taarifa za oda na uweke oda bila kikwazo.',
  phoneLinkCheckoutNotice: 'Akaunti yako inahitaji namba ya simu iliyothibitishwa kabla ya kuweka oda. Bado unaweza kulipa kwa namba tofauti ya simu.',
  phoneLinkSuccess: 'Namba ya simu imethibitishwa na kuunganishwa na akaunti yako.',
  phoneLinkSkipForNow: 'Si sasa',
  phoneLinkBtn: 'Thibitisha namba ya simu',

  // Ukurasa wa mwanzo wa kuingia
  authContinueWithPhone: 'Endelea na namba ya simu',
  authSignInWithEmail: 'Ingia kwa barua pepe',
  authExploreAsGuest: 'Gundua vyakula kwanza (Kama mgeni)',
  authPartnerQuestion: 'Wewe ni mwenye mgahawa au jiko?',
  authPartnerDesc: 'Sajili jiko lako na uanze kupokea oda.',
  authPartnerCta: 'Tovuti ya Washirika',
};
