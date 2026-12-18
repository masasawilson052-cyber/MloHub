export const IS_DEMO_BUILD =
  process.env.EXPO_PUBLIC_APP_ENV === 'demo' ||
  process.env.EXPO_PUBLIC_APP_ENV === 'test';
