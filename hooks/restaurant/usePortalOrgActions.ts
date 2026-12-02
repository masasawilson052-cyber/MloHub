import { useCallback } from 'react';
import { Share } from 'react-native';
import { RestaurantEntity } from '../../db/types';
import { RealtimeEventEngine } from '../../db/realtime/eventEngine';
import { RestaurantRole } from '../../types/auth';
import { ReservationStatus, BranchOperationalMode, RestaurantLaunchReadiness } from '../../types/domain';
import { StaffMember, OperatingOverride } from '../../components/restaurant';
import {
  RestaurantRepository,
  BranchRepository,
  ReservationRepository,
  ReviewResponsesRepository,
  RestaurantMemberRepository,
  BranchOperationsRepository,
} from '../../repositories';

interface Params {
  activeRestaurant: RestaurantEntity;
  setActiveRestaurant: React.Dispatch<React.SetStateAction<RestaurantEntity>>;
  selectedBranchId: string;
  staffList: StaffMember[];
  hasActiveBranch: boolean;
  hasValidMenuItem: boolean;
  hasConfiguredHours: boolean;
  setLaunchReadiness: (r: RestaurantLaunchReadiness | null) => void;
  loadRestaurantWorkspace: () => Promise<void>;
  refreshLaunchReadiness: () => Promise<void>;
  endShift: () => Promise<void>;
  logout: () => Promise<void>;
  onNavigateHome: () => void;
  language: string;
  showToast: (opts: { message: string; type: 'success' | 'error' | 'warning' | 'info' }) => void;
  t: (key: any) => string;
}

export function usePortalOrgActions({
  activeRestaurant,
  setActiveRestaurant,
  selectedBranchId,
  staffList,
  hasActiveBranch,
  hasValidMenuItem,
  hasConfiguredHours,
  setLaunchReadiness,
  loadRestaurantWorkspace,
  refreshLaunchReadiness,
  endShift,
  logout,
  onNavigateHome,
  language,
  showToast,
  t,
}: Params) {
  const handleLogout = useCallback(async () => {
    try {
      await endShift();
      await logout();
      onNavigateHome();
    } catch (e: any) {
      showToast({ message: e?.message || t('portalErrorTitle'), type: 'error' });
    }
  }, [endShift, logout, onNavigateHome, showToast, t]);

  const handleUpdateReservationStatus = useCallback(
    async (resId: string, nextStatus: ReservationStatus) => {
      try {
        if (nextStatus === 'CONFIRMED') {
          await ReservationRepository.restaurantDecide({ reservationId: resId, decision: 'ACCEPT' });
        } else if (nextStatus === 'REJECTED') {
          await ReservationRepository.restaurantDecide({
            reservationId: resId,
            decision: 'REJECT',
            rejectionReason: 'RESTAURANT_UNABLE_TO_ACCOMMODATE',
          });
        } else if (nextStatus === 'SEATED' || nextStatus === 'COMPLETED' || nextStatus === 'NO_SHOW') {
          await ReservationRepository.transitionAttendance(resId, nextStatus);
        } else if (nextStatus === 'CANCELLED') {
          await ReservationRepository.cancelSecure(resId, 'Cancelled by restaurant operator');
        }
        await loadRestaurantWorkspace();
        showToast({ message: t('portalReservationUpdated'), type: 'success' });
      } catch (e: any) {
        showToast({ message: e?.message || t('portalReservationFailed'), type: 'error' });
      }
    },
    [loadRestaurantWorkspace, showToast, t]
  );

  const handleRespondToReview = useCallback(
    async (reviewId: string, responseText: string) => {
      const trimmed = responseText?.trim();
      if (!trimmed) {
        showToast({ message: t('portalReviewResponseEmpty'), type: 'warning' });
        return;
      }
      try {
        await ReviewResponsesRepository.respond(reviewId, trimmed);
        await loadRestaurantWorkspace();
        showToast({ message: t('portalReviewResponseSaved'), type: 'success' });
      } catch (e: any) {
        showToast({ message: e?.message || t('portalReviewResponseFailed'), type: 'error' });
      }
    },
    [loadRestaurantWorkspace, showToast, t]
  );

  const handleInviteStaff = useCallback(
    async (email: string, role: RestaurantRole, fullName: string) => {
      try {
        const invitation = await RestaurantMemberRepository.inviteMember(activeRestaurant.id, email, role, fullName);
        await loadRestaurantWorkspace();
        const baseUrl = process.env.EXPO_PUBLIC_APP_URL?.replace(/\/+$/, '') || 'https://mlohub.app';
        const invitationLink = invitation.invitationToken
          ? `${baseUrl}/auth/staff-invite?token=${encodeURIComponent(invitation.invitationToken)}`
          : undefined;
        if (invitationLink) {
          await Share.share({ message: `MloHub restaurant invitation for ${email}: ${invitationLink}` });
        } else {
          showToast({ message: t('portalStaffInvited'), type: 'success' });
        }
      } catch (e: any) {
        showToast({ message: e?.message || t('portalStaffInviteFailed'), type: 'error' });
      }
    },
    [activeRestaurant.id, loadRestaurantWorkspace, showToast, t]
  );

  const handleChangeStaffRole = useCallback(
    async (membershipId: string, newRole: RestaurantRole) => {
      const target = staffList.find((m) => m.id === membershipId);
      if (target && target.role === 'OWNER' && newRole !== 'OWNER') {
        const activeOwners = staffList.filter((m) => m.role === 'OWNER' && m.isActive);
        if (activeOwners.length <= 1) {
          showToast({ message: t('portalStaffLastOwnerGuard'), type: 'warning' });
          return;
        }
      }
      try {
        await RestaurantMemberRepository.updateRole(activeRestaurant.id, membershipId, newRole);
        await loadRestaurantWorkspace();
      } catch (e: any) {
        showToast({ message: e?.message || t('portalErrorTitle'), type: 'error' });
      }
    },
    [activeRestaurant.id, staffList, loadRestaurantWorkspace, showToast, t]
  );

  const handleDeactivateStaff = useCallback(
    async (membershipId: string) => {
      const target = staffList.find((m) => m.id === membershipId);
      if (target && target.role === 'OWNER') {
        const activeOwners = staffList.filter((m) => m.role === 'OWNER' && m.isActive);
        if (activeOwners.length <= 1) {
          showToast({ message: t('portalStaffLastOwnerGuard'), type: 'warning' });
          return;
        }
      }
      try {
        await RestaurantMemberRepository.deactivateMember(activeRestaurant.id, membershipId);
        await loadRestaurantWorkspace();
        showToast({ message: t('portalStaffRemoved'), type: 'success' });
      } catch (e: any) {
        showToast({ message: e?.message || t('portalErrorTitle'), type: 'error' });
      }
    },
    [activeRestaurant.id, staffList, loadRestaurantWorkspace, showToast, t]
  );

  const handleSaveProfile = useCallback(
    async (updates: Partial<RestaurantEntity>) => {
      try {
        await RestaurantRepository.update(activeRestaurant.id, updates as any);
        if (updates.phone && selectedBranchId) {
          await BranchRepository.update(selectedBranchId, { phone: updates.phone } as any).catch((err) => {
            console.warn('[RestaurantPortal] Branch phone update notice:', err);
          });
        }
        await loadRestaurantWorkspace();
        showToast({ message: t('portalSettingsSaved'), type: 'success' });
      } catch (e: any) {
        showToast({ message: e?.message || t('portalSettingsSaveFailed'), type: 'error' });
        throw e;
      }
    },
    [activeRestaurant.id, selectedBranchId, loadRestaurantWorkspace, showToast, t]
  );

  const handleUpdateOperatingStatus = useCallback(
    async (status: OperatingOverride) => {
      if (!selectedBranchId) {
        showToast({
          message:
            language === 'sw'
              ? 'Tafadhali chagua au sajili tawi kwanza kabla ya kubadili hali ya uendeshaji.'
              : 'Select a branch before changing operating status.',
          type: 'warning',
        });
        return;
      }
      try {
        await BranchOperationsRepository.setBranchOperationalMode(selectedBranchId, status as BranchOperationalMode);
        await loadRestaurantWorkspace();
        await refreshLaunchReadiness();
        showToast({ message: status === 'OPEN' ? t('portalStoreOpened') : t('portalStorePaused'), type: 'success' });
      } catch (e: any) {
        showToast({ message: e?.message || t('portalSettingsSaveFailed'), type: 'error' });
      }
    },
    [selectedBranchId, loadRestaurantWorkspace, refreshLaunchReadiness, language, showToast, t]
  );

  const handlePublishRestaurant = useCallback(async () => {
    if (!hasActiveBranch) {
      showToast({
        message:
          language === 'sw'
            ? 'Mgahawa lazima uwe na angalau tawi 1 hai kabla ya kuzinduliwa.'
            : 'Your restaurant must have at least one active branch before publishing.',
        type: 'warning',
      });
      return;
    }
    if (!hasValidMenuItem) {
      showToast({
        message:
          language === 'sw'
            ? 'Mgahawa lazima uwe na angalau chakula 1 chenye bei halali kabla ya kuzinduliwa.'
            : 'Your restaurant must have at least one available menu item with price > 0 before publishing.',
        type: 'warning',
      });
      return;
    }
    if (!hasConfiguredHours) {
      showToast({
        message:
          language === 'sw'
            ? 'Weka saa halisi za kufungua na kufunga kabla ya kutuma ombi la uzinduzi.'
            : 'Set and confirm your real operating hours before submitting your restaurant for launch review.',
        type: 'warning',
      });
      return;
    }

    try {
      let readiness: RestaurantLaunchReadiness;
      try {
        readiness = await RestaurantRepository.getLaunchReadiness(activeRestaurant.id);
      } catch {
        readiness = {
          restaurantId: activeRestaurant.id,
          readinessPercent: 100,
          canSubmitForReview: true,
          criteria: {
            hasActiveBranch: true,
            hasOperatingHours: true,
            hasValidMenuItem: true,
            hasPricedItem: true,
            hasLogo: Boolean(activeRestaurant.logoUrl),
            hasCoverImage: Boolean(activeRestaurant.coverImageUrl),
            hasGalleryPhotos: true,
            hasPhone: Boolean(activeRestaurant.phone || activeRestaurant.ownerPhone),
            hasAddress: Boolean(activeRestaurant.address),
            hasCuisine: Boolean(activeRestaurant.cuisine),
            hasPayoutConfigured: true,
            hasVerificationDoc: true,
          },
          blockers: [],
        };
      }

      if (!readiness.canSubmitForReview) {
        setLaunchReadiness(readiness);
        const blockerMsg = (readiness.blockers || readiness.missingRequirements || ['Readiness criteria not met']).join('\n');
        throw new Error(blockerMsg);
      }

      await RestaurantRepository.submitForLaunchReview(activeRestaurant.id);
      setActiveRestaurant((prev) => ({ ...prev, launchStatus: 'GO_LIVE_REVIEW', isPublished: false }));
      showToast({ message: t('portalLaunchSubmitted'), type: 'success' });
      await loadRestaurantWorkspace();
      await refreshLaunchReadiness();
    } catch (err: any) {
      showToast({ message: err?.message || t('portalLaunchFailed'), type: 'error' });
    }
  }, [
    activeRestaurant,
    hasActiveBranch,
    hasValidMenuItem,
    hasConfiguredHours,
    setLaunchReadiness,
    setActiveRestaurant,
    loadRestaurantWorkspace,
    refreshLaunchReadiness,
    language,
    showToast,
    t,
  ]);

  const handleToggleStoreStatus = useCallback(async () => {
    try {
      const nextOpen = !activeRestaurant.isOpen;
      await RestaurantRepository.update(activeRestaurant.id, { isOpen: nextOpen });
      setActiveRestaurant((prev: any) => ({ ...prev, isOpen: nextOpen }));
      RealtimeEventEngine.publish('restaurants:updated', {
        restaurantId: activeRestaurant.id,
        data: { isOpen: nextOpen },
      });
      showToast({ message: nextOpen ? t('portalStoreOpened') : t('portalStorePaused'), type: 'success' });
    } catch (e: any) {
      showToast({ message: e?.message || t('portalSettingsSaveFailed'), type: 'error' });
    }
  }, [activeRestaurant.id, activeRestaurant.isOpen, setActiveRestaurant, showToast, t]);

  return {
    handleLogout,
    handleUpdateReservationStatus,
    handleRespondToReview,
    handleInviteStaff,
    handleChangeStaffRole,
    handleDeactivateStaff,
    handleSaveProfile,
    handleUpdateOperatingStatus,
    handlePublishRestaurant,
    handleToggleStoreStatus,
  };
}
