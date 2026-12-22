import { LaunchZoneItem } from '../../repositories/waitlists.repository';

export function isAreaServedByLaunchZones(
  areaName: string | null | undefined,
  zones: LaunchZoneItem[]
): boolean {
  if (!areaName || zones.length === 0) return true;
  const clean = areaName.trim().toLowerCase();
  if (!clean) return true;
  const openZones = zones.filter((z) => z.isOpen);
  if (openZones.length === 0) return true;
  return openZones.some((z) => z.zoneName.trim().toLowerCase() === clean);
}

export function shouldShowAreaNotServedCard(params: {
  areaName?: string | null;
  zones: LaunchZoneItem[];
  feedItemCount: number;
  browsingAnyway: boolean;
}): boolean {
  if (params.browsingAnyway) return false;
  if (params.feedItemCount > 0) return false;
  return !isAreaServedByLaunchZones(params.areaName, params.zones);
}

export function minutesUntilBranchOpens(
  nextOpenAt: string | null | undefined,
  nowMs: number = Date.now()
): number | null {
  if (!nextOpenAt) return null;
  const parsed = Date.parse(nextOpenAt);
  if (!Number.isFinite(parsed)) return null;
  const diffMin = Math.ceil((parsed - nowMs) / 60000);
  return diffMin > 0 ? diffMin : null;
}

export function shouldShowOpenAlertButton(
  isOpenNow: boolean,
  nextOpenAt?: string | null,
  nowMs: number = Date.now()
): { showButton: boolean; opensInMinutes: number | null } {
  if (isOpenNow) return { showButton: false, opensInMinutes: null };
  const mins = minutesUntilBranchOpens(nextOpenAt, nowMs);
  if (mins != null && mins <= 15) {
    return { showButton: false, opensInMinutes: mins };
  }
  return { showButton: true, opensInMinutes: mins };
}
