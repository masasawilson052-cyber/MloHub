import { CUSTOMER_AREA_EN } from './customerArea.en';
import { CUSTOMER_AREA_SW } from './customerArea.sw';
import { PORTAL_AREA_EN } from './portalArea.en';
import { PORTAL_AREA_SW } from './portalArea.sw';
import { ADMIN_AREA_EN } from './adminArea.en';
import { ADMIN_AREA_SW } from './adminArea.sw';
import { SIGNUP_AREA_EN } from './signupArea.en';
import { SIGNUP_AREA_SW } from './signupArea.sw';
import { BASE_CUSTOMER_EN } from './base.en';
import { BASE_CUSTOMER_SW } from './base.sw';
import type { Language, Translations } from './types';

export const AREA_TRANSLATIONS_EN: Record<string, string> = {
  ...CUSTOMER_AREA_EN,
  ...PORTAL_AREA_EN,
  ...ADMIN_AREA_EN,
  ...SIGNUP_AREA_EN,
};

export const AREA_TRANSLATIONS_SW: Record<string, string> = {
  ...CUSTOMER_AREA_SW,
  ...PORTAL_AREA_SW,
  ...ADMIN_AREA_SW,
  ...SIGNUP_AREA_SW,
};

export const ALL_TRANSLATIONS: Record<Language, Translations> = {
  en: { ...BASE_CUSTOMER_EN, ...AREA_TRANSLATIONS_EN } as unknown as Translations,
  sw: { ...BASE_CUSTOMER_SW, ...AREA_TRANSLATIONS_SW } as unknown as Translations,
};
