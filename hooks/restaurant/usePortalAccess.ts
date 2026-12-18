import { log } from '../../lib/log';
import { useState, useEffect, useCallback } from 'react';
import { resolvePortalAccess } from '../../lib/portalAccess';
import { VerificationDocumentType, RestaurantVerificationDocument } from '../../types/domain';
import {
  listDocumentsForApplication,
  uploadVerificationDocument,
  recordVerificationDocument,
  pickVerificationDocument,
} from '../../services/MerchantVerificationService';
import { ApplicationRepository } from '../../repositories';

interface UsePortalAccessParams {
  authUser: any;
  isAuthLoading: boolean;
  memberships?: any[];
  authActiveRestaurant: any;
  activeWorkspace: any;
  switchWorkspace?: (workspace: any, restaurantId?: string) => Promise<any>;
  refreshProfile?: () => Promise<any>;
  showToast: (opts: { message: string; type: 'success' | 'error' | 'warning' | 'info' }) => void;
  t: (key: any) => string;
}

export function usePortalAccess({
  authUser,
  isAuthLoading,
  memberships,
  authActiveRestaurant,
  activeWorkspace,
  switchWorkspace,
  refreshProfile,
  showToast,
  t,
}: UsePortalAccessParams) {
  const [checkingApp, setCheckingApp] = useState(false);
  const [userApp, setUserApp] = useState<any | null>(null);
  const [portalDocs, setPortalDocs] = useState<RestaurantVerificationDocument[]>([]);
  const [isUploadingDocType, setIsUploadingDocType] = useState<string | null>(null);

  const fetchPortalDocs = useCallback(async (appId: string) => {
    try {
      setPortalDocs(await listDocumentsForApplication(appId));
    } catch {
      setPortalDocs([]);
    }
  }, []);

  useEffect(() => {
    if (userApp?.id) fetchPortalDocs(userApp.id);
  }, [userApp?.id, fetchPortalDocs]);

  const handleUploadPortalDoc = async (docType: VerificationDocumentType) => {
    if (!userApp?.id || !authUser?.id) {
      showToast({ message: t('portalErrorTitle'), type: 'error' });
      return;
    }
    try {
      const picked = await pickVerificationDocument();
      if (!picked) return;
      setIsUploadingDocType(docType);
      const uploadRes = await uploadVerificationDocument({
        userId: authUser.id,
        applicationId: userApp.id,
        documentType: docType,
        uri: picked.uri,
        mimeType: picked.mimeType,
      });
      await recordVerificationDocument({
        applicationId: userApp.id,
        ownerUserId: authUser.id,
        documentType: docType,
        storagePath: uploadRes.path,
      });
      await fetchPortalDocs(userApp.id);
      showToast({ message: t('portalDocUploaded'), type: 'success' });
    } catch (err: any) {
      showToast({ message: err?.message || t('portalDocUploadFailed'), type: 'error' });
    } finally {
      setIsUploadingDocType(null);
    }
  };

  const access = resolvePortalAccess({
    isAuthLoading,
    user: authUser,
    memberships: memberships || [],
    activeRestaurant: authActiveRestaurant,
    activeWorkspace,
    restaurants: authActiveRestaurant ? [authActiveRestaurant] : [],
  });

  useEffect(() => {
    if (access.status === 'CUSTOMER_WORKSPACE') {
      const restId = access.availableRestaurants?.[0]?.id || authActiveRestaurant?.id || memberships?.[0]?.restaurantId;
      if (restId && switchWorkspace) switchWorkspace('RESTAURANT_OWNER', restId).catch(console.warn);
    }
  }, [access.status, access.availableRestaurants, authActiveRestaurant?.id, memberships, switchWorkspace]);

  useEffect(() => {
    if (!authUser || access.status === 'AUTHORIZED' || access.status === 'LOADING') return;
    let isMounted = true;
    (async () => {
      try {
        setCheckingApp(true);
        const myApps = await ApplicationRepository.listMine(authUser.email);
        if (!isMounted) return;
        const approved = myApps.find((a) => a.status === 'APPROVED');
        if (approved) {
          if (refreshProfile) await refreshProfile();
          const targetRestId = approved.restaurantId || authActiveRestaurant?.id || memberships?.[0]?.restaurantId;
          if (targetRestId && switchWorkspace) await switchWorkspace('RESTAURANT_OWNER', targetRestId);
          return;
        }
        const matched =
          myApps.find((a) => a.status === 'CHANGES_REQUESTED' || (a.notes && a.notes.includes('[CHANGES_REQUESTED]'))) ||
          myApps.find((a) => a.status === 'PENDING' || a.status === 'SUBMITTED' || a.status === 'UNDER_REVIEW') ||
          myApps.find((a) => a.status === 'REJECTED');
        if (matched) setUserApp(matched);
      } catch (e) {
        log.warn('[RestaurantPortal] Application check warning:', e);
      } finally {
        if (isMounted) setCheckingApp(false);
      }
    })();
    return () => {
      isMounted = false;
    };
  }, [authUser?.id, authUser?.email, access.status]);

  return {
    access,
    checkingApp,
    userApp,
    setUserApp,
    portalDocs,
    isUploadingDocType,
    handleUploadPortalDoc,
  };
}
