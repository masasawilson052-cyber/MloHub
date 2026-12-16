import { COMMON_EN } from './areas/common.en';
import { CUSTOMER_PART1_EN } from './areas/customer.part1.en';
import { CUSTOMER_PART2_EN } from './areas/customer.part2.en';
import { RESTAURANT_PART1_EN } from './areas/restaurant.part1.en';
import { RESTAURANT_PART2_EN } from './areas/restaurant.part2.en';
import { RESTAURANT_PART3_EN } from './areas/restaurant.part3.en';
import { RESTAURANT_PART4_EN } from './areas/restaurant.part4.en';
import { CASH_EN } from './areas/cash.en';
import { PAYMENTS_P43_EN } from './areas/payments.en';
import { MONEY_OUT_EN } from './areas/moneyOut.en';
import { INVOICING_EN } from './areas/invoicing.en';
import { MONEY_CONTROLS_EN } from './areas/moneyControls.en';
import { ADMIN_STAFF_EN } from './areas/adminStaff.en';
import { SUPPORT_INBOX_EN } from './areas/supportInbox.en';
import { OPERATIONS_ZONES_EN } from './areas/operationsZones.en';
import { THREE60_MODERATION_EN } from './areas/three60Moderation.en';
import { SCALE_AUDIT_ALERTS_EN } from './areas/scaleAuditAlerts.en';
import { ADMIN_PART1_EN } from './areas/admin.part1.en';
import { ADMIN_PART2_EN } from './areas/admin.part2.en';
import { SIGNUP_EN } from './areas/signup.en';
import { NOTIFICATIONS_EN } from './areas/notifications.en';
import { UI_SEMANTIC_PART1_EN } from './areas/uiSemantic.part1.en';
import { UI_SEMANTIC_PART2_EN } from './areas/uiSemantic.part2.en';
import { COMMON_SW } from './areas/common.sw';
import { CUSTOMER_PART1_SW } from './areas/customer.part1.sw';
import { CUSTOMER_PART2_SW } from './areas/customer.part2.sw';
import { RESTAURANT_PART1_SW } from './areas/restaurant.part1.sw';
import { RESTAURANT_PART2_SW } from './areas/restaurant.part2.sw';
import { RESTAURANT_PART3_SW } from './areas/restaurant.part3.sw';
import { RESTAURANT_PART4_SW } from './areas/restaurant.part4.sw';
import { CASH_SW } from './areas/cash.sw';
import { PAYMENTS_P43_SW } from './areas/payments.sw';
import { MONEY_OUT_SW } from './areas/moneyOut.sw';
import { INVOICING_SW } from './areas/invoicing.sw';
import { MONEY_CONTROLS_SW } from './areas/moneyControls.sw';
import { ADMIN_STAFF_SW } from './areas/adminStaff.sw';
import { SUPPORT_INBOX_SW } from './areas/supportInbox.sw';
import { OPERATIONS_ZONES_SW } from './areas/operationsZones.sw';
import { THREE60_MODERATION_SW } from './areas/three60Moderation.sw';
import { SCALE_AUDIT_ALERTS_SW } from './areas/scaleAuditAlerts.sw';
import { ADMIN_PART1_SW } from './areas/admin.part1.sw';
import { ADMIN_PART2_SW } from './areas/admin.part2.sw';
import { SIGNUP_SW } from './areas/signup.sw';
import { NOTIFICATIONS_SW } from './areas/notifications.sw';
import { UI_SEMANTIC_PART1_SW } from './areas/uiSemantic.part1.sw';
import { UI_SEMANTIC_PART2_SW } from './areas/uiSemantic.part2.sw';

export const AREA_TRANSLATIONS_EN: Record<string, string> = {
  ...COMMON_EN,
  ...CUSTOMER_PART1_EN,
  ...CUSTOMER_PART2_EN,
  ...RESTAURANT_PART1_EN,
  ...RESTAURANT_PART2_EN,
  ...RESTAURANT_PART3_EN,
  ...RESTAURANT_PART4_EN,
  ...CASH_EN,
  ...PAYMENTS_P43_EN,
  ...MONEY_OUT_EN,
  ...INVOICING_EN,
  ...MONEY_CONTROLS_EN,
  ...ADMIN_STAFF_EN,
  ...SUPPORT_INBOX_EN,
  ...OPERATIONS_ZONES_EN,
  ...THREE60_MODERATION_EN,
  ...SCALE_AUDIT_ALERTS_EN,
  ...ADMIN_PART1_EN,
  ...ADMIN_PART2_EN,
  ...SIGNUP_EN,
  ...NOTIFICATIONS_EN,
  ...UI_SEMANTIC_PART1_EN,
  ...UI_SEMANTIC_PART2_EN,
};

export const AREA_TRANSLATIONS_SW: Record<string, string> = {
  ...COMMON_SW,
  ...CUSTOMER_PART1_SW,
  ...CUSTOMER_PART2_SW,
  ...RESTAURANT_PART1_SW,
  ...RESTAURANT_PART2_SW,
  ...RESTAURANT_PART3_SW,
  ...RESTAURANT_PART4_SW,
  ...CASH_SW,
  ...PAYMENTS_P43_SW,
  ...MONEY_OUT_SW,
  ...INVOICING_SW,
  ...MONEY_CONTROLS_SW,
  ...ADMIN_STAFF_SW,
  ...SUPPORT_INBOX_SW,
  ...OPERATIONS_ZONES_SW,
  ...THREE60_MODERATION_SW,
  ...SCALE_AUDIT_ALERTS_SW,
  ...ADMIN_PART1_SW,
  ...ADMIN_PART2_SW,
  ...SIGNUP_SW,
  ...NOTIFICATIONS_SW,
  ...UI_SEMANTIC_PART1_SW,
  ...UI_SEMANTIC_PART2_SW,
};

let activeLanguage: 'en' | 'sw' = 'en';

export function setActiveLanguage(lang: 'en' | 'sw'): void {
  activeLanguage = lang === 'sw' ? 'sw' : 'en';
}

export function getActiveLanguage(): 'en' | 'sw' {
  return activeLanguage;
}

export function translate(
  key: string,
  lang: 'en' | 'sw' | string = activeLanguage,
  params?: Record<string, string | number | null | undefined>
): string {
  const dict = lang === 'sw' ? AREA_TRANSLATIONS_SW : AREA_TRANSLATIONS_EN;
  let text = dict[key] ?? AREA_TRANSLATIONS_EN[key] ?? key;
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      text = text.split(`{${k}}`).join(v == null ? '' : String(v));
    }
  }
  return text;
}

/**
 * Picks a localized data field (e.g. dish.nameEn / dish.nameSw) without inline language ternaries.
 */
export function pickLocalized<T>(lang: 'en' | 'sw' | string, enVal: T, swVal: T): T {
  return lang === 'sw' ? (swVal ?? enVal) : (enVal ?? swVal);
}
