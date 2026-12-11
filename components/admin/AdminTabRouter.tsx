import React from 'react';
import {
  AdminTabId,
  AdminOverview,
  ApplicationsQueue,
  RestaurantsManager,
  VerificationCenter,
  CustomerReportsAdmin,
  OrdersMonitor,
  PaymentsMonitor,
  UsersManager,
  AdminUsersManager,
  NotificationsCenter,
  AuditLogViewer,
  PlatformAnalytics,
  SystemHealth,
  AdminSettings,
  RefundsDisputesCenter,
  SettlementsPayoutsCenter,
  LiveOpsBoard,
} from './index';
import { UserEntity, RestaurantEntity, AuditLogEntity } from '../../db/types';
import { RestaurantApplication, DataReport } from '../../types/domain';
import { createAdminActions } from '../../hooks/admin/useAdminActions';

interface AdminTabRouterProps {
  activeTab: AdminTabId;
  language: 'en' | 'sw';
  activeUser: { id: string; role?: string };
  applications: RestaurantApplication[];
  restaurants: RestaurantEntity[];
  reports: DataReport[];
  allUsers: UserEntity[];
  adminUsersList: UserEntity[];
  auditLogs: AuditLogEntity[];
  actions: ReturnType<typeof createAdminActions>;
  onSelectTab: (tab: AdminTabId) => void;
  onLiveRedCountChange: (count: number) => void;
}

export const AdminTabRouter: React.FC<AdminTabRouterProps> = ({
  activeTab,
  language,
  activeUser,
  applications,
  restaurants,
  reports,
  allUsers,
  adminUsersList,
  auditLogs,
  actions,
  onSelectTab,
  onLiveRedCountChange,
}) => {
  switch (activeTab) {
    case 'LIVE':
      return <LiveOpsBoard language={language} onRedCountChange={onLiveRedCountChange} />;
    case 'OVERVIEW':
      return <AdminOverview onNavigateTab={onSelectTab} language={language} />;
    case 'APPLICATIONS':
      return (
        <ApplicationsQueue
          applications={applications as any}
          onApprove={actions.handleApproveApp}
          onReject={actions.handleRejectApp}
          onRequestChanges={actions.handleRequestAppChanges}
          onInspectRestaurant={() => onSelectTab('RESTAURANTS')}
          language={language}
        />
      );
    case 'RESTAURANTS':
      return (
        <RestaurantsManager
          restaurants={restaurants}
          onSuspend={actions.handleSuspendRestaurant}
          onReactivate={actions.handleReactivateRestaurant}
          onDelete={actions.handleDeleteRestaurant}
          onArchive={actions.handleArchiveRestaurant}
          onUnarchive={actions.handleUnarchiveRestaurant}
          onApproveLaunch={actions.handleApproveLaunch}
          onRequestLaunchCorrections={actions.handleRequestLaunchCorrections}
          language={language}
        />
      );
    case 'VERIFICATION':
      return (
        <VerificationCenter
          restaurants={restaurants}
          onTriggerReverification={actions.handleTriggerReverification}
          language={language}
        />
      );
    case 'REPORTS':
      return (
        <CustomerReportsAdmin
          reports={reports}
          onResolveReport={actions.handleResolveReport}
          language={language}
        />
      );
    case 'ORDERS':
      return <OrdersMonitor language={language} />;
    case 'PAYMENTS':
      return <PaymentsMonitor language={language} />;
    case 'REFUNDS':
      return <RefundsDisputesCenter language={language} />;
    case 'SETTLEMENTS':
      return <SettlementsPayoutsCenter language={language} />;
    case 'USERS':
      return (
        <UsersManager
          users={allUsers}
          onToggleSuspendUser={actions.handleToggleSuspendUser}
          language={language}
        />
      );
    case 'ADMIN_USERS':
      return (
        <AdminUsersManager
          currentUserId={activeUser.id}
          currentUserRole={activeUser.role}
          adminUsers={adminUsersList}
          onGrantAdmin={actions.handleGrantAdmin}
          onRevokeAdmin={actions.handleRevokeAdmin}
          language={language}
        />
      );
    case 'NOTIFICATIONS':
      return <NotificationsCenter language={language} />;
    case 'AUDIT_LOGS':
      return <AuditLogViewer logs={auditLogs} language={language} />;
    case 'ANALYTICS':
      return <PlatformAnalytics language={language} />;
    case 'HEALTH':
      return <SystemHealth language={language} />;
    case 'SETTINGS':
      return <AdminSettings language={language} />;
    default:
      return <LiveOpsBoard language={language} onRedCountChange={onLiveRedCountChange} />;
  }
};
