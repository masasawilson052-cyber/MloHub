import type { PortalTranslations } from './portal.en';
import type { SIGNUP_EN } from './signup.en';
import type { AdminTranslations } from './admin.en';
import type { DiscoveryTranslations } from './discovery.en';
import type { PhoneAuthTranslations } from './phoneAuth.en';
import type { OrdersP16Translations } from './ordersP16.en';

export type SignupTranslations = Record<keyof typeof SIGNUP_EN, string>;
export type Language = 'en' | 'sw';

export interface Translations
  extends PortalTranslations,
    SignupTranslations,
    AdminTranslations,
    DiscoveryTranslations,
    PhoneAuthTranslations,
    OrdersP16Translations {
  // Tabs
  tabHome: string;
  tabExplore: string;
  tabOrders: string;
  tabCustom: string;
  tabBookings: string;
  tabAccount: string;
  tabProfile: string;

  // Header
  selectArea: string;
  savedFavorites: string;
  changeLanguage: string;
  notifications: string;

  // Hero Section
  eyebrowHero: string;
  heroHeading1: string;
  heroHeading2: string;
  heroSub: string;
  searchPlaceholder: string;
  filterTitle: string;
  filterWithin3km: string;
  filterOpenNow: string;
  filterRating4: string;
  filterBudget: string;
  resetFilters: string;
  statsRestaurants: string;
  statsRating: string;
  statsPrices: string;

  // Service Cards
  exploreEyebrow: string;
  exploreTitle: string;
  serviceNearbyLabel: string;
  serviceNearbyDetail: string;
  serviceCompareLabel: string;
  serviceCompareDetail: string;
  serviceReserveLabel: string;
  serviceReserveDetail: string;
  serviceTopRatedLabel: string;
  serviceTopRatedDetail: string;

  // Custom Meal Banner
  customBadge: string;
  customBannerHeading: string;
  customBannerSub: string;
  step1: string;
  step1Desc: string;
  step2: string;
  step2Desc: string;
  step3: string;
  step3Desc: string;
  startCustomRequest: string;

  // Popular Restaurants
  popularEyebrow: string;
  popularTitle: string;
  placesCount: string;
  mealsFrom: string;
  reserveBtn: string;
  viewMenuBtn: string;
  topPickBadge: string;
  verifiedBadge: string;
  openBadge: string;
  closedBadge: string;
  noRestaurantsTitle: string;
  noRestaurantsMsg: string;
  clearFilters: string;

  // Why MloHub
  whyEyebrow: string;
  whyHeading: string;
  why1Title: string;
  why1Desc: string;
  why2Title: string;
  why2Desc: string;
  why3Title: string;
  why3Desc: string;

  // Explore Screen
  explorePageEyebrow: string;
  explorePageTitle: string;
  sortBy: string;
  sortTopRated: string;
  sortDistance: string;
  sortPrice: string;

  // Custom Meal Screen
  customPageBadge: string;
  customPageHeading: string;
  customPageSub: string;
  submitRequestTitle: string;
  cravingLabel: string;
  cravingPlaceholder: string;
  budgetLabel: string;
  servingsLabel: string;
  broadcastBtn: string;
  broadcastSuccessTitle: string;
  broadcastSuccessText: string;
  incomingOfferTag: string;
  submitAnotherBtn: string;

  // Bookings Screen
  bookingsEyebrow: string;
  bookingsTitle: string;
  upcomingBookingsHeading: string;
  bookNearbyHeading: string;
  bookTableBtn: string;
  confirmedStatus: string;
  partyLabel: string;
  timeLabel: string;

  // Profile & Customer Menu Editor
  profileRole: string;
  savedPlacesStat: string;
  customMealsStat: string;
  bookingsStat: string;
  customerOrdersEyebrow: string;
  customerOrdersTitle: string;
  newRequestBtn: string;
  customerOrdersDesc: string;
  pendingStatus: string;
  confirmedChefStatus: string;
  editMenuBtn: string;
  cancelBtn: string;
  menuLockedNotice: string;
  simulateChefAccept: string;
  resetToPending: string;
  noOrdersTitle: string;
  noOrdersSub: string;
  createFirstRequestBtn: string;

  // Edit Modal
  editModalBadge: string;
  editModalTitle: string;
  dishNameLabel: string;
  instructionsLabel: string;
  instructionsPlaceholder: string;
  quickTagsLabel: string;
  diningMethodLabel: string;
  deliveryOpt: string;
  dineInOpt: string;
  takeawayOpt: string;
  editNoticeText: string;
  discardBtn: string;
  saveMenuBtn: string;
  orderLockedAlertTitle: string;
  orderLockedAlertMsg: string;

  // Preferences
  preferencesTitle: string;
  prefNeighborhood: string;
  prefAlerts: string;
  prefLanguage: string;
  prefOnboarding: string;
  alertsEnabled: string;

  // Modals General
  selectAreaTitle: string;
  selectAreaSub: string;
  tableReservationTitle: string;
  instantReservationSub: string;
  numGuestsLabel: string;
  dateLabel: string;
  timeSlotLabel: string;
  confirmBookingBtn: string;
  bookingSuccessTitle: string;
  bookingSuccessMsg: string;
  doneBtn: string;

  // Notifications
  notifTitle: string;
  notifMarkAllRead: string;
  notifTabAll: string;
  notifTabReservations: string;
  notifTabOrders: string;
  notifTabPayments: string;
  notifTabOffers: string;
  notifEmptyTitle: string;
  notifEmptySub: string;
  notifSettingsTitle: string;
  notifSettingsSub: string;
  notifActionViewReservation: string;
  notifActionViewOrder: string;
  notifActionViewReceipt: string;
  notifActionRate: string;
  notifActionGetDirections: string;
  notifActionFindAnother: string;
  notifActionRetryPayment: string;
  notifSimulateIncoming: string;

  // Exact 3-Slide User Onboarding Walkthrough
  onboardingSkip: string;
  onboardingBack: string;
  onboardingNext: string;
  onboardingGetStarted: string;
  onboardingStartExploring: string;
  onboardingSlide1Title: string;
  onboardingSlide1Sub: string;
  onboardingSlide2Title: string;
  onboardingSlide2Sub: string;
  onboardingSlide3Title: string;
  onboardingSlide3Sub: string;

  // One-Screen Welcome Sheet
  welcomeTagline: string;
  welcomeStartBtn: string;
  welcomeUseLocationBtn: string;
  welcomeChooseAreaBtn: string;
  welcomeLanguageLabel: string;
  welcomeLocationUnavailable: string;
  welcomeCurrentArea: string;
  welcomeCloseBtn: string;

  // Dish Card & Trust System
  trustBadgeVerifiedToday: string;
  trustBadgeConfirmedRecently: string;
  trustBadgeAging: string;
  trustBadgeNeedsVerification: string;
  trustBadgeUnverified: string;
  trustBadgeUnderReview: string;
  trustBadgeDisputed: string;

  trustDescVerifiedToday: string;
  trustDescConfirmedRecently: string;
  trustDescAging: string;
  trustDescNeedsVerification: string;
  trustDescUnverified: string;
  trustDescUnderReview: string;
  trustDescDisputed: string;

  trustIndicatorLabel: string;
  trustTapForDetails: string;

  availableBadge: string;
  lowStockBadge: string;
  soldOutBadge: string;
  newDishBadge: string;

  compareAction: string;
  compareActionActive: string;
  compareActionAccessibility: string;
  addOrderAction: string;
  addOrderActionAccessibility: string;
  mlohubDishPlaceholder: string;
  cardAccessibilityAt: string;
  cardAccessibilityAway: string;

  // Restaurant Page & Decision Facts
  factsOpenNow: string;
  factsOpensAt: string;
  factsClosed: string;
  factsNotTakingOrders: string;
  factsDeliveryFrom: string;
  factsFinalFeeAtCheckout: string;
  factsDeliveryNotAvailable: string;
  factsEstTime: string;
  factsMinOrder: string;
  factsNoMinOrder: string;
  factsServiceDelivery: string;
  factsServiceTakeaway: string;
  factsServiceDineIn: string;
  factsServiceReservations: string;
  restaurantLoading: string;
  restaurantLoadError: string;
  restaurantRetry: string;
  reserveTableBtn: string;
  menuAllCategories: string;
  itemsCount: string;
  itemSingularCount: string;
  mamaNtilie: string;

  // Image Upload & Media
  imageUploadTooLarge: string;
  imageUploadFailed: string;
  imageGalleryPermissionDenied: string;
  imageCameraPermissionDenied: string;

  // Platform Fee Rules
  feeRulesTitle: string;
  feeRulesSubtitle: string;
  feeRulesServiceFeeBps: string;
  feeRulesServiceFeeBpsHint: string;
  feeRulesServiceFeeMin: string;
  feeRulesServiceFeeMinHint: string;
  feeRulesServiceFeeMax: string;
  feeRulesServiceFeeMaxHint: string;
  feeRulesDeliveryMinOrder: string;
  feeRulesDeliveryMinOrderHint: string;
  feeRulesMinOrderTakeaway: string;
  feeRulesMinOrderTakeawayHint: string;
  feeRulesCommDelivery: string;
  feeRulesCommDeliveryHint: string;
  feeRulesCommTakeaway: string;
  feeRulesCommTakeawayHint: string;
  feeRulesCommDineIn: string;
  feeRulesCommDineInHint: string;
  feeRulesFreeDays: string;
  feeRulesFreeDaysHint: string;
  feeRulesReasonLabel: string;
  feeRulesReasonPlaceholder: string;
  feeRulesSaveBtn: string;
  feeRulesSaving: string;
  feeRulesLiveExampleTitle: string;
  feeRulesExampleSubtotal: string;
  feeRulesExampleServiceFee: string;
  feeRulesExampleCommission: string;
  feeRulesExamplePayout: string;
  feeRulesInvalidPercent: string;
  feeRulesInvalidNumber: string;
  feeRulesReasonRequired: string;
  feeRulesUpdatedSuccess: string;
  feeRulesUpdateError: string;
  feeRulesConfirmTitle: string;
  feeRulesConfirmDesc: string;
  feeRulesConfirmCancel: string;
  feeRulesConfirmSubmit: string;

  // Cart & Checkout Resilience
  itemCountSingular: string;
  itemCountPlural: string;
  cartUpdatedNotice: string;
  deliveryFromX: string;
  deliveryFeeAtCheckout: string;
  estimatedTotal: string;
  deliveryMinimumNudge: string;
  deliveryMinimumDesc: string;
  backToMenu: string;
  switchToTakeaway: string;
  branchRequired: string;
  deliveryAddressRequired: string;
  deliveryRangeExceeded: string;
  phoneRequired: string;
  orderFailed: string;
  deliveryMinimumNotMet: string;
  paymentIncomplete: string;
  signInToCheckout: string;
  signInSubtitle: string;
  tabSignIn: string;
  tabQuickSignUp: string;
  emailOrPhoneLabel: string;
  passwordLabel: string;
  fullNameLabel: string;
  phoneLabel: string;
  signInBtn: string;
  signUpBtn: string;
  termsAgree: string;
  forgotPasswordLink: string;
  authEmailPhoneRequired: string;
  authPasswordRequired: string;
  authInvalidCredentials: string;
  authFullNameRequired: string;
  authValidContactRequired: string;
  authPasswordLength: string;
  authTermsRequired: string;
  authRegistrationFailed: string;

  // Cart & Orders
  cartTitle: string;
  cartClear: string;
  cartEmptyTitle: string;
  cartEmptyMsg: string;
  cartEmptyAction: string;
  cartSubtotal: string;
  cartDeliveryFee: string;
  cartServiceFee: string;
  cartEstimatedTotal: string;
  cartTotal: string;
  cartProceedReview: string;
  cartNotePrefix: string;

  // Fulfillment Options
  fulfillmentMethod: string;
  fulfillmentDelivery: string;
  fulfillmentTakeaway: string;
  fulfillmentDineIn: string;

  // Checkout Review Details
  checkoutDeliveryAddress: string;
  checkoutAddressPlaceholder: string;
  checkoutSavedAddressHome: string;
  checkoutSavedAddressWork: string;
  checkoutSavedAddressSaved: string;
  checkoutRoutePricing: string;
  checkoutRouteCalculating: string;
  checkoutOutsideRadius: string;
  checkoutRouteVerified: string;
  checkoutPinLocation: string;
  checkoutDeliveryArea: string;
  checkoutEstMins: string;
  checkoutMinOrderPrefix: string;
  checkoutItemsOrdered: string;
  checkoutFoodSubtotal: string;
  checkoutEstimatedDelivery: string;
  checkoutSetLocationPrompt: string;
  checkoutPlatformServiceFee: string;
  checkoutContinuePayment: string;
  checkoutCreatingOrder: string;
  checkoutSecuringOrder: string;
  checkoutPaymentConfirmed: string;
  checkoutOrderNumber: string;
  checkoutAwaitingAcceptance: string;
  checkoutTrackOrder: string;
  checkoutBackHome: string;
  checkoutNudgeAddMore: string;
  checkoutNudgeMinimumProgress: string;
  checkoutNudgeBackMenu: string;
  checkoutNudgeSwitchTakeaway: string;
  checkoutReviewTitle: string;
  checkoutConfirmedTitle: string;
  checkoutRestaurantSection: string;
  checkoutChangeLocation: string;
  checkoutPricingDisclaimer: string;
  verifiedKitchen: string;
  fromAmount: string;
  cartViewOrder: string;
  cartViewCartBar: string;

  // Guided Payment Journey
  paymentHeaderTag: string;
  paymentTitleMeal: string;
  paymentTitleReservation: string;
  paymentTitleCustomMeal: string;
  paymentStepMethod: string;
  paymentStepMethodSub: string;
  paymentContinuePhone: string;
  paymentStepPhone: string;
  paymentPhoneSub: string;
  paymentChange: string;
  paymentPhoneLabel: string;
  paymentPhonePlaceholder: string;
  paymentRequestPrompt: string;
  paymentBack: string;
  paymentDispatching: string;
  paymentConnectingCarrier: string;
  paymentCheckPhone: string;
  paymentPromptSent: string;
  paymentUssdFallbackNotice: string;
  paymentIvePaid: string;
  paymentVerifyingStatus: string;
  paymentApproveOnPhone: string;
  paymentTimedOut: string;
  paymentRetrySame: string;
  paymentChangeMethod: string;
  paymentSuccessTitle: string;
  paymentSuccessSubtitle: string;
  paymentReceiptAmount: string;
  paymentReceiptRef: string;
  paymentReceiptCarrier: string;
  paymentReceiptTime: string;
  paymentContinueOrder: string;
  paymentDepositDue: string;
  paymentTotalPayable: string;
  paymentPhoneEmpty: string;
  paymentPhoneInvalid: string;
  paymentWalletSuggested: string;
  paymentSecurityPinNotice: string;

  // Fee Breakdown Component
  feeBreakdownFoodSubtotal: string;
  feeBreakdownDeliveryFee: string;
  feeBreakdownDeliveryFeePaidToYou: string;
  feeBreakdownServiceFee: string;
  feeBreakdownDiscount: string;
  feeBreakdownTotal: string;
  feeBreakdownServiceFeeTooltipTitle: string;
  feeBreakdownServiceFeeTooltipEn: string;
  feeBreakdownServiceFeeTooltipSw: string;

  // Order Confirmation & WhatsApp
  orderConfirmedTitle: string;
  orderConfirmedSubtitle: string;
  orderNumberLabel: string;
  orderRestaurantLabel: string;
  orderItemsLabel: string;
  orderTotalPaidLabel: string;
  orderEstimatedTimeLabel: string;
  orderTrackButton: string;
  orderShareWhatsAppButton: string;
  orderNextStepLabel: string;
  orderNextStepDesc: string;

  // Restaurant Earnings & Welcome Month
  earningsWelcomeMonthBadge: string;
  earningsWelcomeMonthEnds: string;
  earningsFoodTotal: string;
  earningsCommissionRate: string;
  earningsCommissionAmount: string;
  earningsDeliveryShare: string;
  earningsNetToReceive: string;

  // Order Tracking, Milestones & Live Status
  trackingStepReceived: string;
  trackingStepAccepted: string;
  trackingStepCooking: string;
  trackingStepOnTheWay: string;
  trackingStepDelivered: string;
  trackingStepReadyForPickup: string;
  trackingStepPickedUp: string;
  trackingStepServed: string;
  trackingWaitingForRestaurant: string;
  trackingArrivesBy: string;
  trackingReadyBy: string;
  trackingInMinutes: string;
  trackingRunningLate: string;
  trackingCallRestaurant: string;
  trackingGetHelp: string;
  trackingUpdatedJustNow: string;
  trackingOrderRejected: string;
  trackingOrderCancelled: string;
  trackingReasonLabel: string;
  trackingRefundStatusLabel: string;
  trackingActiveBannerPrefix: string;
  trackingActiveBannerArrives: string;
  trackingActiveBannerReady: string;
  commonRetry: string;
  commonGoBack: string;
  commonOfflineBanner: string;
  commonEmptyDefault: string;
  commonErrorDefault: string;
  commonPartnerBadge: string;
  tabOrdersActiveA11y: string;
  profileAppearanceLabel: string;
  profileLanguageLabel: string;
  profileLangEnglish: string;
  profileLangSwahili: string;
  profileThemeLight: string;
  profileThemeDark: string;
  profileThemeAuto: string;
  profileCustomMeals: string;
  profileCustomMealsSub: string;
  ordersTableBookings: string;
  ordersTableBookingsSub: string;
}
