import { COMMON_EN } from './areas/common.en';
import { CUSTOMER_PART1_EN } from './areas/customer.part1.en';
import { CUSTOMER_PART2_EN } from './areas/customer.part2.en';
import { PAYMENTS_P43_EN } from './areas/payments.en';
import { NOTIFICATIONS_EN } from './areas/notifications.en';
import { UI_SEMANTIC_PART1_EN } from './areas/uiSemantic.part1.en';
import { UI_SEMANTIC_PART2_EN } from './areas/uiSemantic.part2.en';

export const CUSTOMER_AREA_EN: Record<string, string> = {
  ...COMMON_EN,
  ...CUSTOMER_PART1_EN,
  ...CUSTOMER_PART2_EN,
  ...PAYMENTS_P43_EN,
  ...NOTIFICATIONS_EN,
  ...UI_SEMANTIC_PART1_EN,
  ...UI_SEMANTIC_PART2_EN,
};
