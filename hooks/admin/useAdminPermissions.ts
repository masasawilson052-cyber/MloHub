import { useCallback, useEffect, useState } from 'react';
import type { AdminPermission, UserRole } from '../../types/auth';
import { AdminStaffRepository, MyAdminPermissionsState } from '../../repositories/adminStaff.repository';

export function useAdminPermissions(enabled: boolean) {
  const [state, setState] = useState<MyAdminPermissionsState>({
    is_staff: false,
    roles: [],
    permissions: [],
    aal: null,
  });
  const [loading, setLoading] = useState(enabled);

  const refresh = useCallback(async () => {
    if (!enabled) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const next = await AdminStaffRepository.getMyPermissions();
      setState(next);
    } finally {
      setLoading(false);
    }
  }, [enabled]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const hasPermission = useCallback(
    (perm?: AdminPermission): boolean => {
      if (!perm) return true;
      if (state.roles.includes('SUPER_ADMIN' as UserRole)) return true;
      return state.permissions.includes(perm);
    },
    [state.permissions, state.roles]
  );

  return {
    ...state,
    loading,
    hasPermission,
    refresh,
  };
}
