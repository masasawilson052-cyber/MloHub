import { COMMON_SW } from './areas/common.sw';
import { CUSTOMER_PART1_SW } from './areas/customer.part1.sw';
import { CUSTOMER_PART2_SW } from './areas/customer.part2.sw';
import { PAYMENTS_P43_SW } from './areas/payments.sw';
import { NOTIFICATIONS_SW } from './areas/notifications.sw';
import { UI_SEMANTIC_PART1_SW } from './areas/uiSemantic.part1.sw';
import { UI_SEMANTIC_PART2_SW } from './areas/uiSemantic.part2.sw';

export const CUSTOMER_AREA_SW: Record<string, string> = {
  ...COMMON_SW,
  ...CUSTOMER_PART1_SW,
  ...CUSTOMER_PART2_SW,
  ...PAYMENTS_P43_SW,
  ...NOTIFICATIONS_SW,
  ...UI_SEMANTIC_PART1_SW,
  ...UI_SEMANTIC_PART2_SW,
};
