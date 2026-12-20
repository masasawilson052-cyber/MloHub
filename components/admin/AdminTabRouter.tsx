import React from 'react';
import {
  AdminTabId,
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
  SupportInboxPanel,
  OperationsScreen,
  ServiceZonesScreen,
  ModerationQueueScreen,
  TrustSignalsScreen,
  AdminReferralsPanel,
  AdminOfferReportPanel,
} from './index';
import { AdminPromotionsPanel } from './AdminPromotionsPanel';
import { AdminPilotDashboardPanel } from './AdminPilotDashboardPanel';
import { UserEntity, AdminPermission } from '../../types/auth';
import { RestaurantEntity, AuditLogEntity } from '../../types/entities';
import { ADMIN_NAV_ITEMS } from './AdminSidebar';
import { Card } from '../ui/Card';
import { Icon } from '../ui/Icon';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { Typography } from '../../theme/typography';
import { Text, View } from 'react-native';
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
  hasPermission?: (perm?: AdminPermission) => boolean;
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
  hasPermission,
  onSelectTab,
  onLiveRedCountChange,
}) => {
  const { t } = useLanguage();
  const { colors } = useTheme();
  const navMeta = ADMIN_NAV_ITEMS.find((item) => item.id === activeTab);
  if (hasPermission && navMeta?.requiredPermission && !hasPermission(navMeta.requiredPermission)) {
    return (
      <View style={{ padding: 20 }}>
        <Card style={{ padding: 24, alignItems: 'center', gap: 10 }}>
          <Icon name="shield" size={36} color={colors.danger} />
          <Text style={{ color: colors.textPrimary, fontWeight: '700', fontSize: Typography.heading.fontSize }}>
            {t('admin.staff.tabRestrictedTitle')}
          </Text>
          <Text style={{ color: colors.textSecondary, textAlign: 'center' }}>
            {t('admin.staff.tabRestrictedBody')}
          </Text>
        </Card>
      </View>
    );
  }
  switch (activeTab) {
    case 'OPERATIONS':
      return <OperationsScreen />;
    case 'SERVICE_ZONES':
      return (
        <ServiceZonesScreen
          canEditSettings={hasPermission ? hasPermission('settings.edit') : true}
          canActOps={hasPermission ? hasPermission('ops.act') : true}
        />
      );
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
    case 'SUPPORT_INBOX':
      return <SupportInboxPanel canModerate={hasPermission ? hasPermission('moderation.act') : false} />;
    case 'MODERATION':
      return <ModerationQueueScreen />;
    case 'PROMOTIONS':
      return <AdminPromotionsPanel />;
    case 'TRUST_SIGNALS':
      return <TrustSignalsScreen />;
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
    case 'REFERRALS':
      return <AdminReferralsPanel hasPermission={hasPermission} />;
    case 'OFFER_REPORT':
      return <AdminOfferReportPanel />;
    case 'PILOT':
      return <AdminPilotDashboardPanel />;
    case 'HEALTH':
      return <SystemHealth language={language} />;
    case 'SETTINGS':
      return <AdminSettings language={language} />;
    default:
      return <LiveOpsBoard language={language} onRedCountChange={onLiveRedCountChange} />;
  }
};
