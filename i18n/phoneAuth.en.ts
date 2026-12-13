export const PHONE_AUTH_EN = {
  // Step 1 — Phone number
  phoneAuthStep1Title: 'Enter your phone number',
  phoneAuthStep1Subtitle: 'We will send a 6-digit verification code by SMS to sign you in or create your account.',
  phoneAuthPhoneLabel: 'Tanzania phone number',
  phoneAuthPhonePlaceholder: '0754 123 456',
  phoneAuthPhoneHint: 'Accepts 07..., 06..., or 255...',
  phoneAuthPhoneInvalid: 'Enter a valid Tanzania mobile number (e.g. 0754 123 456).',
  phoneAuthSendCode: 'Send code',
  phoneAuthSendingCode: 'Sending code...',
  phoneAuthUseEmailInstead: 'Use email instead',
  phoneAuthUsePhoneInstead: 'Use phone number instead',
  phoneAuthStepIndicator: 'Step {step} of {total}',

  // Email account conflict
  phoneAuthEmailConflictTitle: 'This number belongs to an email account',
  phoneAuthEmailConflictBody:
    'We found an existing email account with this phone number. Sign in with your email first, then link this phone so you do not create a duplicate account.',
  phoneAuthSignInEmailToLink: 'Sign in with email, then link this phone',

  // Step 2 — 6-digit code
  phoneAuthStep2Title: 'Enter the 6-digit code',
  phoneAuthStep2Subtitle: 'We sent a code to {phone}',
  phoneAuthCodeLabel: 'Verification code',
  phoneAuthCodePlaceholder: '123456',
  phoneAuthCodeInvalid: 'Enter the 6-digit code sent to your phone.',
  phoneAuthVerifyBtn: 'Verify & continue',
  phoneAuthVerifyingBtn: 'Verifying...',
  phoneAuthResendIn: 'Resend code in {seconds}s',
  phoneAuthResendNow: 'Resend code',
  phoneAuthChangeNumber: 'Change number',
  phoneAuthCodeResent: 'A new code has been sent.',
  phoneAuthRateLimited: 'Too many code requests. Please wait an hour and try again.',
  phoneAuthInvalidCode: 'That code is invalid or expired. Please try again.',

  // Step 3 — New user profile
  phoneAuthStep3Title: 'Tell us your name',
  phoneAuthStep3Subtitle: 'Just one last step so restaurants know who is ordering.',
  phoneAuthNameLabel: 'Your name',
  phoneAuthNamePlaceholder: 'e.g. Amina Hassan',
  phoneAuthNameRequired: 'Please enter your name (at least 2 characters).',
  phoneAuthEmailOptionalLabel: 'Email (optional)',
  phoneAuthEmailOptionalPlaceholder: 'amina@example.com',
  phoneAuthEmailInvalid: 'Please enter a valid email address or leave it blank.',
  phoneAuthFinishBtn: 'Finish & continue',
  phoneAuthSavingProfile: 'Saving...',

  // Link phone for existing email accounts & checkout guard
  phoneLinkTitle: 'Verify your phone number',
  phoneLinkSubtitle: 'Add and verify your mobile number once so you can receive order updates and check out smoothly.',
  phoneLinkCheckoutNotice: 'Your account needs a verified phone number before placing an order. You can still pay with a different mobile money number.',
  phoneLinkSuccess: 'Phone number verified and linked to your account.',
  phoneLinkSkipForNow: 'Not now',
  phoneLinkBtn: 'Verify phone number',

  // Auth landing
  authContinueWithPhone: 'Continue with phone number',
  authSignInWithEmail: 'Sign in with email',
  authExploreAsGuest: 'Explore food first (Browse as guest)',
  authPartnerQuestion: 'Are you a restaurant partner?',
  authPartnerDesc: 'List your kitchen and start receiving orders.',
  authPartnerCta: 'Partner Portal',
} as const;

export type PhoneAuthTranslations = Record<keyof typeof PHONE_AUTH_EN, string>;
