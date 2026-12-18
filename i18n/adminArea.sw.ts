import { ADMIN_SW } from './admin.sw';
import { ADMIN_PART1_SW } from './areas/admin.part1.sw';
import { ADMIN_PART2_SW } from './areas/admin.part2.sw';
import { MONEY_CONTROLS_SW } from './areas/moneyControls.sw';
import { ADMIN_STAFF_SW } from './areas/adminStaff.sw';
import { SUPPORT_INBOX_SW } from './areas/supportInbox.sw';
import { OPERATIONS_ZONES_SW } from './areas/operationsZones.sw';
import { THREE60_MODERATION_SW } from './areas/three60Moderation.sw';
import { SCALE_AUDIT_ALERTS_SW } from './areas/scaleAuditAlerts.sw';

export const ADMIN_AREA_SW: Record<string, string> = {
  ...ADMIN_SW,
  ...ADMIN_PART1_SW,
  ...ADMIN_PART2_SW,
  ...MONEY_CONTROLS_SW,
  ...ADMIN_STAFF_SW,
  ...SUPPORT_INBOX_SW,
  ...OPERATIONS_ZONES_SW,
  ...THREE60_MODERATION_SW,
  ...SCALE_AUDIT_ALERTS_SW,
};
