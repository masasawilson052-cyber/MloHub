import type { PortalTranslations } from './portal.en';

export const portalSw: PortalTranslations = {
  // Core kitchen & navigation words
  portalOrder: 'Agizo',
  portalOrders: 'Maagizo',
  portalAccept: 'Kubali',
  portalReject: 'Kataa',
  portalCooking: 'Inapikwa',
  portalReady: 'Tayari',
  portalEarnings: 'Mapato',
  portalKitchen: 'Jikoni',
  portalMenu: 'Menyu',
  portalToday: 'Leo',
  portalOverview: 'Muhtasari',
  portalCustomMeals: 'Vyakula Maalum',
  portalReservations: 'Nafasi za Meza',
  portalReviews: 'Maoni',
  portalAnalytics: 'Takwimu',
  portalStaff: 'Wafanyakazi',
  portalSettings: 'Mipangilio',

  // Common actions & dialogs
  portalConfirm: 'Thibitisha',
  portalCancel: 'Ghairi',
  portalSave: 'Hifadhi',
  portalDelete: 'Futa',
  portalArchive: 'Ondoa',
  portalClose: 'Funga',
  portalRetry: 'Jaribu tena',
  portalRefreshStatus: 'Angalia tena',
  portalGoHome: 'Rudi nyumbani',
  portalSignOut: 'Toka',
  portalSignOutConfirmTitle: 'Ungependa kutoka?',
  portalSignOutConfirmMsg: 'Hautapokea arifa za maagizo mapya kwenye kifaa hiki hadi uingie tena.',
  portalErrorTitle: 'Hitilafu imetokea',
  portalSaved: 'Imehifadhiwa',

  // Daily summary card
  portalFoodSales: 'Mauzo ya chakula',
  portalMloHubCommission: 'Kamisheni ya MloHub',
  portalNetEarnings: 'Mapato halisi',
  portalMissedOrders: 'Yaliyokosekana',
  portalMedianAccept: 'Muda wa kukubali',
  portalOnTimeReady: 'Tayari kwa wakati',
  portalDelayedOrders: 'Yaliyochelewa',
  portalRatingToday: 'Tathmini ya leo',
  portalNoOrdersYet: 'Hakuna maagizo bado',

  // Orders & kitchen alerts/toasts
  portalOrderAccepted: 'Agizo limekubaliwa na kupelekwa jikoni.',
  portalOrderRejected: 'Agizo limekataliwa na mteja amearifiwa.',
  portalOrderRejectTitle: 'Kataa agizo hili?',
  portalOrderRejectMsg: 'Mteja atarejeshewa pesa zake moja kwa moja.',
  portalOrderStatusUpdated: 'Hali ya agizo imesasishwa.',
  portalOrderDelayFailed: 'Imeshindikana kuongeza muda wa agizo.',
  portalOrderUpdateFailed: 'Imeshindikana kusasisha agizo.',

  // Menu & categories
  portalMenuSaved: 'Chakula kimehifadhiwa.',
  portalMenuSaveFailed: 'Imeshindikana kuhifadhi chakula.',
  portalMenuArchiveTitle: 'Ondoa chakula kwenye menyu?',
  portalMenuArchiveMsg: 'Wateja hawataona chakula hiki tena.',
  portalMenuArchived: 'Chakula kimeondolewa kwenye menyu.',
  portalMenuVerified: 'Bei za menyu zimethibitishwa.',
  portalCategoryAdded: 'Kundi limeongezwa.',
  portalCategoryDeleteTitle: 'Ondoa kundi hili?',
  portalCategoryDeleteMsg: 'Vyakula vilivyopo vitabaki kwenye menyu yako.',
  portalCategoryDeleted: 'Kundi limeondolewa.',
  portalDishAvailable: 'Imewekwa inapatikana.',
  portalDishSoldOut: 'Imewekwa imeisha leo.',

  // Staff
  portalStaffInvited: 'Mwaliko wa mfanyakazi umetumwa.',
  portalStaffInviteFailed: 'Imeshindikana kutuma mwaliko.',
  portalStaffRoleUpdated: 'Jukumu la mfanyakazi limesasishwa.',
  portalStaffLastOwnerGuard: 'Huwezi kubadilisha au kumwondoa mmiliki wa pekee.',
  portalStaffRemoveTitle: 'Mwondoe mfanyakazi huyu?',
  portalStaffRemoveMsg: 'Atapoteza uwezo wa kuingia kwenye mfumo huu mara moja.',
  portalStaffRemoved: 'Mfanyakazi ameondolewa.',

  // Earnings & payouts
  portalNoPaymentActivity: 'Hakuna malipo bado.',
  portalPayoutDestSaved: 'Akaunti ya malipo imehifadhiwa. Uthibitisho wa MloHub unahitajika kabla ya kuwezesha malipo.',
  portalPayoutDestFailed: 'Imeshindikana kuhifadhi akaunti ya malipo.',
  portalPayoutDestDefaultSet: 'Akaunti kuu ya malipo imesasishwa.',
  portalPayoutDestRemoveTitle: 'Ondoa akaunti ya malipo?',
  portalPayoutDestRemoveMsg: 'Malipo yajayo hayatatumwa kwenye akaunti hii.',
  portalPayoutDestRemoved: 'Akaunti ya malipo imeondolewa.',
  portalExportFailed: 'Imeshindikana kuhamisha taarifa.',

  // Refunds & disputes
  portalRefundApproved: 'Jibu la marejesho limetumwa.',
  portalRefundFailed: 'Imeshindikana kutuma jibu la marejesho.',
  portalDisputeSubmitted: 'Ushahidi wa mgogoro umetumwa.',
  portalDisputeFailed: 'Imeshindikana kutuma ushahidi.',

  // Settings & onboarding
  portalSettingsSaved: 'Mipangilio imehifadhiwa.',
  portalSettingsSaveFailed: 'Imeshindikana kuhifadhi mipangilio.',
  portalStorePaused: 'Duka limesitishwa kwa muda. Maagizo mapya yamesimamishwa.',
  portalStoreOpened: 'Duka limefunguliwa kupokea maagizo.',
  portalHoursSaved: 'Saa za kazi zimehifadhiwa.',
  portalZoneSaved: 'Eneo la uwasilishaji limehifadhiwa.',
  portalZoneDeleteTitle: 'Futa eneo la uwasilishaji?',
  portalZoneDeleteMsg: 'Wateja katika eneo hili hawataona gharama hii tena.',
  portalZoneDeleted: 'Eneo la uwasilishaji limefutwa.',
  portalDocUploaded: 'Nyaraka imepakiwa kwa uhakiki.',
  portalDocUploadFailed: 'Imeshindikana kupakia nyaraka.',
  portalLaunchSubmitted: 'Imewasilishwa kwa uhakiki wa uzinduzi.',
  portalLaunchFailed: 'Imeshindikana kuwasilisha kwa uhakiki.',
  portalAppStillUnderReview: 'Ombi lako bado linakaguliwa na msimamizi.',
  portalStoreApprovedLive: 'Mgahawa wako umeidhinishwa na upo hewani.',

  // Custom meals, reservations & reviews
  portalNewCustomMealToast: 'Ombi jipya la chakula maalum limepokelewa.',
  portalQuoteSubmitted: 'Ofa imetumwa kwa mteja.',
  portalQuoteFailed: 'Imeshindikana kutuma ofa.',
  portalReservationUpdated: 'Nafasi ya meza imesasishwa.',
  portalReservationFailed: 'Imeshindikana kusasisha nafasi ya meza.',
  portalReviewResponseSaved: 'Jibu lako limetumwa kwa mteja.',
  portalReviewResponseEmpty: 'Tafadhali andika jibu kabla ya kutuma.',
  portalReviewResponseFailed: 'Imeshindikana kutuma jibu.',

  // Audited price change confirmation & admin phone verification
  portalLargePriceConfirmTitle: 'Thibitisha mabadiliko makubwa ya bei',
  portalLargePriceConfirmPrompt: 'Una uhakika?',
  portalLargePriceGoBack: 'Rudi urekebishe',
  portalLargePriceConfirmSave: 'Ndiyo, hifadhi',
  adminPhoneVerified: 'Simu imethibitishwa',
  adminPhoneNotVerified: 'Haijathibitishwa',

  // Realtime connection states & build stamp
  portalStatusLive: 'Hewani',
  portalStatusConnecting: 'Inaunganisha',
  portalStatusReconnecting: 'Inaunganisha upya',
  portalStatusOffline: 'Nje ya mtandao',
  portalBuildVersionLabel: 'Toleo la Programu',

  // P7-5 Kadi ya Stempu za Uaminifu
  portalStampCardTitle: 'Kadi ya Stempu za Uaminifu',
  portalStampCardSubtitle: 'Wazawadie wateja wa kudumu punguzo la asilimia kila oda ya N iliyolipwa na kukamilika (stempu 1 kwa siku, siku 90).',
  portalStampTargetLabel: 'Idadi ya oda (3–10)',
  portalStampDiscountLabel: 'Punguzo % (1–50)',
  portalStampHoldersLabel: 'Wateja wenye kadi',
  portalStampRedeemedLabel: 'Zawadi zilizotumika',
  portalStampSaveBtn: 'Hifadhi Kadi ya Stempu',
  portalStampSavedToast: 'Kadi ya stempu imehifadhiwa.',
};
