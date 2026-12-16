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

export async function performSignOut(params: {
  clearSession: () => Promise<void>;
  cleanup: () => Promise<void>;
  authSignOut: () => Promise<void>;
  applyAuthState: () => Promise<void>;
}): Promise<void> {
  try {
    await params.clearSession();
  } catch {
    // non-fatal
  }
  try {
    await params.cleanup();
  } catch {
    // non-fatal: continue sign-out when offline
  }
  await params.authSignOut();
  await params.applyAuthState();
}
