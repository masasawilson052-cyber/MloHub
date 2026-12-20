export type AppPlatformVariant = 'unified' | 'customer' | 'partner' | 'admin';

export function getAppPlatformVariant(): AppPlatformVariant {
  const envVariant =
    typeof process !== 'undefined' && process.env?.EXPO_PUBLIC_APP_VARIANT
      ? String(process.env.EXPO_PUBLIC_APP_VARIANT).trim().toLowerCase()
      : undefined;

  if (envVariant === 'customer' || envVariant === 'partner' || envVariant === 'admin') {
    return envVariant;
  }

  return 'unified';
}

export function isCustomerOnlyApp(): boolean {
  return getAppPlatformVariant() === 'customer';
}

export function isPartnerOnlyApp(): boolean {
  return getAppPlatformVariant() === 'partner';
}

export function isAdminOnlyApp(): boolean {
  return getAppPlatformVariant() === 'admin';
}
