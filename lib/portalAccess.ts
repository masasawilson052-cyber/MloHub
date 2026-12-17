import type {
  RestaurantEntity,
  RestaurantMembershipEntity,
  UserEntity,
} from '../db/types';

export interface PortalAccessResolution {
  status: 'LOADING' | 'UNAUTHENTICATED' | 'DENIED' | 'AWAITING_ASSIGNMENT' | 'AUTHORIZED' | 'CUSTOMER_WORKSPACE';
  restaurant?: RestaurantEntity;
  availableRestaurants?: RestaurantEntity[];
}

function getRolesList(user: Partial<UserEntity> | null | undefined): string[] {
  if (!user) return [];
  if (Array.isArray(user.roles) && user.roles.length > 0) return user.roles.map(String);
  return user.role ? [String(user.role)] : [];
}

function isActiveMem(m: RestaurantMembershipEntity): boolean {
  return (m as any).isActive !== false && (!m.status || m.status === 'ACTIVE');
}

export function resolvePortalAccess(params: {
  isAuthLoading: boolean;
  isReady?: boolean;
  user: UserEntity | Partial<UserEntity> | null;
  activeWorkspace?: 'CUSTOMER' | 'RESTAURANT_OWNER' | 'MLOHUB_ADMIN' | null;
  memberships: RestaurantMembershipEntity[];
  restaurants?: RestaurantEntity[];
  activeRestaurant?: RestaurantEntity | null;
}): PortalAccessResolution {
  const { isAuthLoading, isReady = true, user, activeWorkspace, memberships, restaurants = [], activeRestaurant } = params;

  if (isAuthLoading || !isReady) return { status: 'LOADING' };
  if (!user) return { status: 'UNAUTHENTICATED' };
  if (user.status === 'SUSPENDED' || user.status === 'INACTIVE') return { status: 'DENIED' };

  const userRoles = getRolesList(user);
  const isAdmin = userRoles.includes('ADMIN') || userRoles.includes('SUPER_ADMIN');
  const isRestaurantOwnerOrStaff =
    userRoles.includes('RESTAURANT_OWNER') ||
    userRoles.includes('RESTAURANT_STAFF') ||
    (user as any)?.accountType === 'RESTAURANT';

  const activeMemberships = (memberships || []).filter(
    (m) => m.userId === user.id && isActiveMem(m),
  );

  const availableRestaurants =
    restaurants.length > 0
      ? restaurants.filter(
          (r) => activeMemberships.some((m) => m.restaurantId === r.id) || (isAdmin && r.id === user.activeRestaurantId),
        )
      : activeRestaurant
      ? [activeRestaurant]
      : [];

  if (
    !isAdmin &&
    !isRestaurantOwnerOrStaff &&
    activeMemberships.length === 0 &&
    (String(user.role) === 'CUSTOMER' || !user.roles || user.roles.every((r) => String(r) === 'CUSTOMER'))
  ) {
    return { status: 'DENIED' };
  }

  if (activeWorkspace === 'CUSTOMER') {
    return { status: 'CUSTOMER_WORKSPACE', availableRestaurants };
  }

  let resolved: RestaurantEntity | undefined;
  if (
    activeRestaurant &&
    (activeMemberships.some((m) => m.restaurantId === activeRestaurant.id) ||
      isAdmin ||
      activeRestaurant.ownerId === user.id)
  ) {
    resolved = activeRestaurant;
  } else if (activeMemberships.length > 0 && restaurants.length > 0) {
    const memRestId = activeMemberships[0].restaurantId;
    resolved = restaurants.find((r) => r.id === memRestId);
  } else if (isAdmin && user.activeRestaurantId && restaurants.length > 0) {
    resolved = restaurants.find((r) => r.id === user.activeRestaurantId);
  }

  if (!resolved) return { status: 'AWAITING_ASSIGNMENT' };
  return { status: 'AUTHORIZED', restaurant: resolved };
}
