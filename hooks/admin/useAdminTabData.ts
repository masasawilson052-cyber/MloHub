import { useCallback, useEffect, useRef, useState } from 'react';
import { UserRole, UserEntity } from '../../types/auth';
import { RestaurantEntity, AuditLogEntity } from '../../types/entities';
import {
  RestaurantRepository,
  AdminActionInboxRepository,
} from '../../repositories';
import {
  fetchApplicationsPage,
  fetchDataReportsPage,
  fetchProfilesPage,
  fetchAuditLogsPage,
} from '../../repositories/adminScaleAlerts.repository';
import { AdminActionInboxItem } from '../../types/admin';
import { RestaurantApplication, DataReport } from '../../types/domain';
import { AdminTabId } from '../../components/admin/AdminSidebar';

export function useAdminTabData(activeTab: AdminTabId, isAuthorized: boolean) {
  const [applications, setApplications] = useState<RestaurantApplication[]>([]);
  const [restaurants, setRestaurants] = useState<RestaurantEntity[]>([]);
  const [reports, setReports] = useState<DataReport[]>([]);
  const [allUsers, setAllUsers] = useState<UserEntity[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntity[]>([]);
  const [actionInbox, setActionInbox] = useState<AdminActionInboxItem[]>([]);
  const [isLoadingInbox, setIsLoadingInbox] = useState(false);
  const [actionInboxError, setActionInboxError] = useState<string | null>(null);

  const [isRefreshing, setIsRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const loadedTabsRef = useRef<Set<string>>(new Set());

  const loadTabSlice = useCallback(async (tab: AdminTabId, force = false) => {
    const sliceKey =
      tab === 'RESTAURANTS' || tab === 'VERIFICATION'
        ? 'RESTAURANTS'
        : tab === 'USERS' || tab === 'ADMIN_USERS'
        ? 'USERS'
        : tab;

    if (!force && loadedTabsRef.current.has(sliceKey)) return;

    // Self-contained server-RPC tabs load their own data on mount
    if (
      [
        'LIVE',
        'OVERVIEW',
        'ORDERS',
        'PAYMENTS',
        'REFUNDS',
        'SETTLEMENTS',
        'ANALYTICS',
        'NOTIFICATIONS',
        'HEALTH',
        'SETTINGS',
      ].includes(tab)
    ) {
      return;
    }

    setIsRefreshing(true);
    setLoadError(null);
    try {
      if (sliceKey === 'APPLICATIONS') {
        const pageRes = await fetchApplicationsPage({ page: 1, pageSize: 25 });
        setApplications((pageRes.rows || []) as unknown as RestaurantApplication[]);
      } else if (sliceKey === 'RESTAURANTS') {
        const rests = await RestaurantRepository.list();
        setRestaurants(
          (rests || []).map((r: any) => ({
            ...r,
            ownerId: r.ownerId || r.owner_id,
            isSuspended: Boolean(r.isSuspended ?? r.is_suspended),
            isVerified: Boolean(r.isVerified ?? r.is_verified),
            isOpen: Boolean(r.isOpen ?? r.is_open),
            sellerTier: r.sellerTier || r.seller_tier,
            verificationStatus: r.verificationStatus || r.verification_status,
            lastVerifiedAt: r.lastVerifiedAt || r.last_verified_at,
          }))
        );
      } else if (sliceKey === 'REPORTS') {
        const pageRes = await fetchDataReportsPage({ page: 1, pageSize: 25 });
        setReports((pageRes.rows || []) as unknown as DataReport[]);
      } else if (sliceKey === 'USERS') {
        const pageRes = await fetchProfilesPage({ page: 1, pageSize: 25 });
        const profiles = pageRes.rows || [];
        setAllUsers(
          (profiles || []).map((p: any) => ({
            id: p.id,
            fullName: p.fullName || p.full_name || '',
            email: p.email || '',
            phone: p.phone || '',
            passwordHash: 'sb-external',
            role: (UserRole as any)[p.role] || UserRole.CUSTOMER,
            roles: Array.isArray(p.roles)
              ? p.roles.map((r: string) => (UserRole as any)[r] || UserRole.CUSTOMER)
              : [(UserRole as any)[p.role] || UserRole.CUSTOMER],
            activeRole: (UserRole as any)[p.role] || UserRole.CUSTOMER,
            activeWorkspace: p.activeWorkspace || p.active_workspace || 'CUSTOMER',
            location: p.location || '',
            status: p.status || 'ACTIVE',
            language: p.language || 'sw',
            createdAt: p.createdAt || p.created_at || new Date().toISOString(),
            updatedAt: p.updatedAt || p.updated_at || new Date().toISOString(),
          }))
        );
      } else if (sliceKey === 'AUDIT_LOGS') {
        const pageRes = await fetchAuditLogsPage({ page: 1, pageSize: 25 });
        const logs = pageRes.rows || [];
        setAuditLogs(
          (logs || []).map((l: any) => ({
            id: l.id,
            adminUserId: l.adminUserId || l.admin_user_id || '',
            adminName: l.adminName || l.admin_name || 'Admin',
            action: l.action,
            targetType: l.targetType || l.target_type || '',
            targetId: l.targetId || l.target_id || '',
            details: typeof l.details === 'string' ? l.details : JSON.stringify(l.details || {}),
            createdAt: l.createdAt || l.created_at,
            timestamp: l.createdAt || l.created_at || new Date().toISOString(),
          }))
        );
      }
      loadedTabsRef.current.add(sliceKey);
    } catch (e: any) {
      setLoadError(e?.message || 'Failed to load section data.');
    } finally {
      setIsRefreshing(false);
    }
  }, []);

  useEffect(() => {
    if (isAuthorized) {
      void loadTabSlice(activeTab, false);
    }
  }, [activeTab, isAuthorized, loadTabSlice]);

  const refreshActiveTab = useCallback(async () => {
    await loadTabSlice(activeTab, true);
  }, [activeTab, loadTabSlice]);

  const refreshActionInbox = useCallback(async () => {
    setIsLoadingInbox(true);
    setActionInboxError(null);
    try {
      setActionInbox(await AdminActionInboxRepository.list(50));
    } catch (e: any) {
      setActionInboxError(e?.message || 'Failed to load action inbox');
    } finally {
      setIsLoadingInbox(false);
    }
  }, []);

  const adminUsersList = allUsers.filter(
    (u) =>
      u.role === UserRole.ADMIN ||
      u.role === UserRole.SUPER_ADMIN ||
      u.roles?.includes(UserRole.ADMIN) ||
      u.roles?.includes(UserRole.SUPER_ADMIN)
  );

  return {
    applications,
    restaurants,
    setRestaurants,
    reports,
    allUsers,
    adminUsersList,
    auditLogs,
    actionInbox,
    isLoadingInbox,
    actionInboxError,
    isRefreshing,
    loadError,
    refreshActiveTab,
    refreshActionInbox,
  };
}
