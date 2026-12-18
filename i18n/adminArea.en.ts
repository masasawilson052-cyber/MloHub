import { ADMIN_EN } from './admin.en';
import { ADMIN_PART1_EN } from './areas/admin.part1.en';
import { ADMIN_PART2_EN } from './areas/admin.part2.en';
import { MONEY_CONTROLS_EN } from './areas/moneyControls.en';
import { ADMIN_STAFF_EN } from './areas/adminStaff.en';
import { SUPPORT_INBOX_EN } from './areas/supportInbox.en';
import { OPERATIONS_ZONES_EN } from './areas/operationsZones.en';
import { THREE60_MODERATION_EN } from './areas/three60Moderation.en';
import { SCALE_AUDIT_ALERTS_EN } from './areas/scaleAuditAlerts.en';

export const ADMIN_AREA_EN: Record<string, string> = {
  ...ADMIN_EN,
  ...ADMIN_PART1_EN,
  ...ADMIN_PART2_EN,
  ...MONEY_CONTROLS_EN,
  ...ADMIN_STAFF_EN,
  ...SUPPORT_INBOX_EN,
  ...OPERATIONS_ZONES_EN,
  ...THREE60_MODERATION_EN,
  ...SCALE_AUDIT_ALERTS_EN,
};
