import { portalEn } from './portal.en';
import { RESTAURANT_PART1_EN } from './areas/restaurant.part1.en';
import { RESTAURANT_PART2_EN } from './areas/restaurant.part2.en';
import { RESTAURANT_PART3_EN } from './areas/restaurant.part3.en';
import { RESTAURANT_PART4_EN } from './areas/restaurant.part4.en';
import { CASH_EN } from './areas/cash.en';
import { MONEY_OUT_EN } from './areas/moneyOut.en';
import { INVOICING_EN } from './areas/invoicing.en';

export const PORTAL_AREA_EN: Record<string, string> = {
  ...portalEn,
  ...RESTAURANT_PART1_EN,
  ...RESTAURANT_PART2_EN,
  ...RESTAURANT_PART3_EN,
  ...RESTAURANT_PART4_EN,
  ...CASH_EN,
  ...MONEY_OUT_EN,
  ...INVOICING_EN,
};
