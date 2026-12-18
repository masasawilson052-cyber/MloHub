import { SIGNUP_SW } from './signup.sw';
import { SIGNUP_SW as SIGNUP_AREA_PART_SW } from './areas/signup.sw';

export const SIGNUP_AREA_SW: Record<string, string> = {
  ...SIGNUP_SW,
  ...SIGNUP_AREA_PART_SW,
};
