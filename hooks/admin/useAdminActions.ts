import { UserRole, UserEntity } from '../../types/auth';
import { RestaurantEntity } from '../../types/entities';
import {
  ApplicationRepository,
  RestaurantRepository,
  DataReportsRepository,
  NotificationRepository,
  ProfileAdminRepository,
} from '../../repositories';
import { RealtimeEventEngine } from '../../lib/realtime/eventEngine';
import { supabase, isSupabaseConfigured } from '../../lib/supabase';

interface AdminActionsDeps {
  activeUserId?: string;
  restaurants: RestaurantEntity[];
  allUsers: UserEntity[];
  setRestaurants: React.Dispatch<React.SetStateAction<RestaurantEntity[]>>;
  refreshActiveTab: () => Promise<void>;
  showToast: (opts: { message: string; type?: 'success' | 'error' | 'info' }) => void;
  onApprovedVendor: (info: {
    businessName: string;
    ownerName: string;
    ownerPhone: string;
    ownerEmail?: string;
    restaurantId: string;
  }) => void;
}

export function createAdminActions(deps: AdminActionsDeps) {
  const requireAdminId = () => {
    if (!deps.activeUserId) throw new Error('Authenticated administrator is required.');
    return deps.activeUserId;
  };

  return {
    handleApproveApp: async (appId: string) => {
      const adminId = requireAdminId();
      const updated = await ApplicationRepository.updateStatus(appId, 'APPROVED', adminId);
      deps.onApprovedVendor({
        businessName: updated.businessName,
        ownerName: updated.ownerName,
        ownerPhone: updated.ownerPhone,
        ownerEmail: updated.ownerEmail,
        restaurantId: updated.restaurantId || updated.id,
      });
      await deps.refreshActiveTab();
    },

    handleRejectApp: async (appId: string, reason: string) => {
      await ApplicationRepository.updateStatus(appId, 'REJECTED', requireAdminId(), reason);
      await deps.refreshActiveTab();
    },

    handleRequestAppChanges: async (appId: string, note: string, items?: any[]) => {
      await ApplicationRepository.updateStatus(appId, 'CHANGES_REQUESTED', requireAdminId(), note, items);
      await deps.refreshActiveTab();
    },

    handleApproveLaunch: async (restaurantId: string) => {
      requireAdminId();
      await RestaurantRepository.approveLaunch(restaurantId);
      RealtimeEventEngine.publish('restaurants:updated', { restaurantId, action: 'PUBLISHED' });
      await deps.refreshActiveTab();
    },

    handleRequestLaunchCorrections: async (restaurantId: string, reason: string) => {
      requireAdminId();
      await RestaurantRepository.requestLaunchCorrections(restaurantId, reason);
      RealtimeEventEngine.publish('restaurants:updated', {
        restaurantId,
        action: 'CORRECTIONS_REQUIRED',
      });
      await deps.refreshActiveTab();
    },

    handleSuspendRestaurant: async (restaurantId: string, reason: string) => {
      requireAdminId();
      await RestaurantRepository.suspendRestaurant(restaurantId, reason);
      RealtimeEventEngine.publish('restaurants:updated', { restaurantId, action: 'SUSPENDED' });
      await deps.refreshActiveTab();
    },

    handleReactivateRestaurant: async (restaurantId: string) => {
      requireAdminId();
      await RestaurantRepository.reactivateRestaurant(restaurantId);
      RealtimeEventEngine.publish('restaurants:updated', { restaurantId, action: 'VERIFIED' });
      await deps.refreshActiveTab();
    },

    handleDeleteRestaurant: async (restaurantId: string) => {
      deps.setRestaurants((prev) => prev.filter((r) => r.id !== restaurantId));
      await RestaurantRepository.deleteRestaurant(restaurantId);
      RealtimeEventEngine.publish('restaurants:updated', { restaurantId, action: 'ARCHIVED' });
      await deps.refreshActiveTab();
    },

    handleArchiveRestaurant: async (restaurantId: string, reason: string) => {
      await RestaurantRepository.archiveRestaurant(restaurantId, reason);
      RealtimeEventEngine.publish('restaurants:updated', { restaurantId, action: 'ARCHIVED' });
      await deps.refreshActiveTab();
    },

    handleUnarchiveRestaurant: async (restaurantId: string) => {
      await RestaurantRepository.unarchiveRestaurant(restaurantId);
      RealtimeEventEngine.publish('restaurants:updated', { restaurantId, action: 'VERIFIED' });
      await deps.refreshActiveTab();
    },

    handleResolveReport: async (
      reportId: string,
      status: 'RESOLVED' | 'REJECTED' | 'INVESTIGATING',
      resolutionNotes?: string
    ) => {
      await DataReportsRepository.resolveReport(
        reportId,
        requireAdminId(),
        status,
        resolutionNotes
      );
      await deps.refreshActiveTab();
    },

    handleTriggerReverification: async (restaurantId: string) => {
      const rest = deps.restaurants.find((r) => r.id === restaurantId);
      if (!rest || !rest.ownerId) return;
      await NotificationRepository.createNotification({
        userId: rest.ownerId,
        type: 'general',
        titleEn: 'Menu Price & Availability Confirmation Required',
        titleSw: 'Uthibitisho wa Bei na Upatikanaji wa Chakula Unahitajika',
        messageEn: `Please review and confirm active menu prices for "${rest.name}".`,
        messageSw: `Tafadhali kagua na thibitisha bei za menyu ya "${rest.name}".`,
        restaurantId,
        actionType: 'VERIFY_PRICES',
      });
    },

    handleGrantAdmin: async (
      email: string,
      _fullName: string,
      role: UserRole.ADMIN | UserRole.SUPER_ADMIN
    ) => {
      requireAdminId();
      const target = deps.allUsers.find((u) => u.email.toLowerCase() === email.toLowerCase());
      if (!target) {
        deps.showToast({
          message: 'User account not found. Ask the user to sign up first.',
          type: 'error',
        });
        return;
      }
      await ProfileAdminRepository.changeRole(
        target.id,
        role,
        role === UserRole.SUPER_ADMIN ? 'SUPER_ADMIN' : 'ADMIN'
      );
      await deps.refreshActiveTab();
    },

    handleRevokeAdmin: async (userId: string) => {
      const adminId = requireAdminId();
      if (userId === adminId) {
        deps.showToast({
          message: 'You cannot revoke your own administrator credentials.',
          type: 'error',
        });
        return;
      }
      await ProfileAdminRepository.changeRole(userId, UserRole.CUSTOMER, 'CUSTOMER');
      await deps.refreshActiveTab();
    },

    handleToggleSuspendUser: async (
      userId: string,
      shouldSuspend: boolean,
      reason?: string
    ) => {
      requireAdminId();
      if (!isSupabaseConfigured()) throw new Error('Supabase is not configured.');
      const { error } = await supabase.rpc('suspend_user_profile_secure', {
        p_user_id: userId,
        p_should_suspend: shouldSuspend,
        p_reason: reason || (shouldSuspend ? 'Administrative suspension' : 'Reinstatement'),
      });
      if (error) throw new Error(error.message);
      await deps.refreshActiveTab();
    },
  };
}
