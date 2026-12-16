export interface SignOutCleanupDeps {
  deactivateDevice: () => Promise<void>;
  deleteWebSubscription: () => Promise<void>;
  dismissAllNotifications: () => Promise<void>;
  clearBadge: () => Promise<void>;
  endLiveActivities: () => Promise<void>;
}

export async function executeSignOutCleanup(deps: SignOutCleanupDeps): Promise<void> {
  await Promise.allSettled([
    deps.deactivateDevice(),
    deps.deleteWebSubscription(),
    deps.dismissAllNotifications(),
    deps.clearBadge(),
    deps.endLiveActivities(),
  ]);
}
