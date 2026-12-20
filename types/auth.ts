export enum UserRole {
  CUSTOMER = 'CUSTOMER',
  RESTAURANT_OWNER = 'RESTAURANT_OWNER',
  RESTAURANT_STAFF = 'RESTAURANT_STAFF',
  ADMIN = 'ADMIN',
  SUPER_ADMIN = 'SUPER_ADMIN',
  OPERATIONS = 'OPERATIONS',
  SUPPORT = 'SUPPORT',
  FINANCE = 'FINANCE',
  MODERATOR = 'MODERATOR',
  ONBOARDING = 'ONBOARDING',
  VIEWER = 'VIEWER',
}

export type AdminStaffRole =
  | UserRole.SUPER_ADMIN
  | UserRole.OPERATIONS
  | UserRole.SUPPORT
  | UserRole.FINANCE
  | UserRole.MODERATOR
  | UserRole.ONBOARDING
  | UserRole.VIEWER;

export type AdminPermission =
  | 'ops.view'
  | 'ops.act'
  | 'support.view'
  | 'support.reply'
  | 'support.refund_request'
  | 'pii.reveal'
  | 'users.suspend'
  | 'restaurants.approve'
  | 'restaurants.suspend'
  | 'moderation.act'
  | 'promotions.manage'
  | 'finance.view'
  | 'finance.approve'
  | 'settings.edit'
  | 'staff.manage'
  | 'audit.view'
  | 'platform.delete';

export const ADMIN_STAFF_ROLES: UserRole[] = [
  UserRole.SUPER_ADMIN,
  UserRole.OPERATIONS,
  UserRole.SUPPORT,
  UserRole.FINANCE,
  UserRole.MODERATOR,
  UserRole.ONBOARDING,
  UserRole.VIEWER,
];

export type WorkspaceType = 'CUSTOMER' | 'RESTAURANT_OWNER' | 'MLOHUB_ADMIN';

export type RestaurantVerificationStatus = 'PENDING_VERIFICATION' | 'VERIFIED' | 'REJECTED' | 'SUSPENDED';

export type RestaurantMemberRole = 'OWNER' | 'MANAGER' | 'CHEF' | 'STAFF' | 'DELIVERY';

export interface UserEntity {
  id: string;
  fullName: string;
  email: string;
  phone: string;
  passwordHash: string;
  role: UserRole;
  roles?: UserRole[];
  activeRole?: UserRole;
  activeWorkspace?: WorkspaceType;
  status?: 'ACTIVE' | 'SUSPENDED' | 'INACTIVE';
  activeRestaurantId?: string;
  location?: string;
  language: 'en' | 'sw';
  avatarEmoji?: string;
  securityPin?: string;
  companyOrGroup?: string;
  memberSince?: string;
  dietaryPreferences?: string[];
  isEmailVerified?: boolean;
  isPhoneVerified?: boolean;
  phoneVerifiedAt?: string;
  notificationPreferences?: { sms?: boolean; push?: boolean; inApp?: boolean; email?: boolean };
  createdAt: string;
  updatedAt: string;
}

export interface CustomerProfileEntity {
  id: string;
  userId: string;
  deliveryAddress: string;
  neighborhood: string;
  dietaryPreferences: string[];
  favoriteCuisineTypes: string[];
  orderNotes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface RestaurantMembershipEntity {
  id: string;
  userId: string;
  restaurantId: string;
  role: RestaurantMemberRole;
  status?: 'ACTIVE' | 'REVOKED';
  permissions: string[];
  isPrimaryOwner: boolean;
  createdAt: string;
}

/**
 * Shared helper to evaluate whether a restaurant membership is active.
 * Compatibility rule: legacy records that lack a 'status' field are treated as ACTIVE.
 * Explicitly revoked ('REVOKED') or inactive statuses return false.
 */
export function isMembershipActive(membership: RestaurantMembershipEntity | undefined | null): boolean {
  if (!membership) return false;
  if (membership.status === 'REVOKED') return false;
  if (membership.status !== undefined && membership.status !== 'ACTIVE') return false;
  return true;
}

export function getUserRoles(user?: Partial<UserEntity> | null): UserRole[] {
  if (!user) return [];
  const roles: UserRole[] = [];
  if (user.roles && Array.isArray(user.roles)) {
    roles.push(...user.roles);
  } else if (user.role && !roles.includes(user.role)) {
    roles.push(user.role);
  }
  if (roles.length === 0) {
    roles.push(UserRole.CUSTOMER);
  }
  return roles;
}

export function hasAdminAccess(user?: Partial<UserEntity> | null): boolean {
  if (!user) return false;
  const roles = getUserRoles(user);
  return roles.includes(UserRole.ADMIN) || ADMIN_STAFF_ROLES.some((r) => roles.includes(r));
}

// DTOs & Auth Payloads
export interface RegisterCustomerDTO {
  fullName: string;
  email: string;
  phone: string;
  password: string;
  location?: string;
  dietaryPreferences?: string[];
  agreeTerms: boolean;
}

export interface RegisterRestaurantDTO {
  ownerFullName: string;
  ownerEmail: string;
  ownerPhone: string;
  password: string;
  restaurantName: string;
  cuisine: string;
  restaurantPhone: string;
  address: string;
  neighborhood: string;
  regionCity: string;
  openingHours: string;
  closingHours: string;
  description?: string;
  lat?: number;
  lng?: number;
  logoUrl?: string;
  coverImageUrl?: string;
  businessRegNumber?: string;
  verificationDocUrl?: string;
  agreeTerms: boolean;
}

export interface LoginDTO {
  emailOrPhone: string;
  password: string;
  rememberMe?: boolean;
}

export type PlatformRole = 'CUSTOMER' | 'RESTAURANT' | 'ADMIN' | 'SUPER_ADMIN';

export type AccountType = PlatformRole;

export type RestaurantRole = 'OWNER' | 'MANAGER' | 'CHEF' | 'STAFF' | 'DELIVERY';

export type RestaurantPermission =
  | 'VIEW_DASHBOARD'
  | 'VIEW_ORDERS'
  | 'MANAGE_ORDERS'
  | 'VIEW_MENU'
  | 'MANAGE_MENU'
  | 'VERIFY_MENU'
  | 'VIEW_RESERVATIONS'
  | 'MANAGE_RESERVATIONS'
  | 'VIEW_REVIEWS'
  | 'VIEW_ANALYTICS'
  | 'VIEW_EARNINGS'
  | 'MANAGE_STAFF'
  | 'MANAGE_RESTAURANT';

export interface UserProfile {
  id: string;
  fullName: string;
  email: string;
  phone?: string;
  accountType: AccountType;
  role: UserRole;
  roles: UserRole[];
  status: 'ACTIVE' | 'SUSPENDED' | 'INACTIVE';
  preferredLanguage?: 'en' | 'sw';
  language?: 'en' | 'sw';
  avatarUrl?: string;
  avatarEmoji?: string;
  securityPin?: string;
  passwordHash?: string;
  location?: string;
  deliveryAddress?: string;
  neighborhood?: string;
  companyOrGroup?: string;
  dietaryPreferences?: string[];
  isPhoneVerified?: boolean;
  activeRestaurantId?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface RestaurantMemberRecord {
  id: string;
  userId: string;
  restaurantId: string;
  role: RestaurantRole;
  status: 'ACTIVE' | 'PENDING' | 'REVOKED' | 'SUSPENDED';
  permissions?: string[];
  isPrimaryOwner?: boolean;
  restaurantName?: string;
  createdAt?: string;
}

export interface AuthenticatedUser {
  id: string;
  email: string;
  fullName: string;
  phone?: string;
  isPhoneVerified?: boolean;
  accountType: AccountType;
  role: UserRole;
  roles: UserRole[];
  status: 'ACTIVE' | 'SUSPENDED' | 'INACTIVE';
  avatarUrl?: string;
  avatarEmoji?: string;
  securityPin?: string;
  passwordHash?: string;
  language?: 'en' | 'sw';
  location?: string;
  companyOrGroup?: string;
  dietaryPreferences?: string[];
  restaurantMemberships: RestaurantMemberRecord[];
  activeRestaurantId?: string;
  activeRole?: UserRole;
  activeWorkspace?: 'CUSTOMER' | 'RESTAURANT_OWNER' | 'MLOHUB_ADMIN';
  createdAt?: string;
  updatedAt?: string;
}
