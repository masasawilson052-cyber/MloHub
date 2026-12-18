import { useState, useEffect, useMemo, useCallback } from 'react';
import { useLocalSearchParams } from 'expo-router';
import { RestaurantEntity } from '../../types/entities';
import { RestaurantRole } from '../../types/auth';
import { RestaurantTab } from '../../components/restaurant';
import { runtimeConfig } from '../../lib/runtimeConfig';
import { getAllowedPortalTabs, resolveSafePortalTab } from '../../constants/restaurantPortal';

interface UsePortalNavigationParams {
  activeRestaurant: RestaurantEntity;
  authUserId?: string;
  memberships?: any[];
}

export function usePortalNavigation({
  activeRestaurant,
  authUserId,
  memberships,
}: UsePortalNavigationParams) {
  const userMembership = useMemo(() => {
    return (memberships || []).find(
      (m: any) => m.restaurantId === activeRestaurant.id && (m.status === 'ACTIVE' || m.isActive !== false)
    );
  }, [memberships, activeRestaurant.id]);

  const userRole: RestaurantRole = useMemo(() => {
    if (userMembership?.role) return userMembership.role as RestaurantRole;
    if (runtimeConfig.allowLocalDataFallbacks) {
      if (activeRestaurant.ownerId && authUserId && activeRestaurant.ownerId === authUserId) {
        return 'OWNER';
      }
      return 'OWNER';
    }
    return 'STAFF';
  }, [userMembership, activeRestaurant.ownerId, authUserId]);

  const allowedTabs = useMemo(() => getAllowedPortalTabs(userRole), [userRole]);

  const searchParams = useLocalSearchParams<{ order?: string; tab?: string }>();
  const [activeTab, setActiveTabState] = useState<RestaurantTab>(() =>
    resolveSafePortalTab(searchParams?.tab, allowedTabs)
  );

  const setActiveTab = useCallback(
    (next: RestaurantTab) => {
      setActiveTabState(resolveSafePortalTab(next, allowedTabs));
    },
    [allowedTabs]
  );

  useEffect(() => {
    if (!allowedTabs.includes(activeTab)) {
      setActiveTabState(resolveSafePortalTab(undefined, allowedTabs));
    }
  }, [allowedTabs, activeTab]);

  useEffect(() => {
    if (searchParams?.tab) {
      setActiveTabState(resolveSafePortalTab(searchParams.tab, allowedTabs));
    }
  }, [searchParams?.tab, allowedTabs]);

  useEffect(() => {
    if (searchParams?.order && allowedTabs.includes('orders')) {
      setActiveTab('orders');
    }
  }, [searchParams?.order, allowedTabs, setActiveTab]);

  return {
    userRole,
    allowedTabs,
    activeTab,
    setActiveTab,
  };
}
