import { portalSw } from './portal.sw';
import { RESTAURANT_PART1_SW } from './areas/restaurant.part1.sw';
import { RESTAURANT_PART2_SW } from './areas/restaurant.part2.sw';
import { RESTAURANT_PART3_SW } from './areas/restaurant.part3.sw';
import { RESTAURANT_PART4_SW } from './areas/restaurant.part4.sw';
import { CASH_SW } from './areas/cash.sw';
import { MONEY_OUT_SW } from './areas/moneyOut.sw';
import { INVOICING_SW } from './areas/invoicing.sw';

export const PORTAL_AREA_SW: Record<string, string> = {
  ...portalSw,
  ...RESTAURANT_PART1_SW,
  ...RESTAURANT_PART2_SW,
  ...RESTAURANT_PART3_SW,
  ...RESTAURANT_PART4_SW,
  ...CASH_SW,
  ...MONEY_OUT_SW,
  ...INVOICING_SW,
};
