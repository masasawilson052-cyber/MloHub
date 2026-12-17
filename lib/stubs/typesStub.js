const UserRole = {
  CUSTOMER: 'CUSTOMER',
  RESTAURANT_OWNER: 'RESTAURANT_OWNER',
  RESTAURANT_STAFF: 'RESTAURANT_STAFF',
  ADMIN: 'ADMIN',
  SUPER_ADMIN: 'SUPER_ADMIN',
  OPERATIONS: 'OPERATIONS',
  SUPPORT: 'SUPPORT',
  FINANCE: 'FINANCE',
  MODERATOR: 'MODERATOR',
  ONBOARDING: 'ONBOARDING',
  VIEWER: 'VIEWER',
};

const ADMIN_STAFF_ROLES = [
  UserRole.SUPER_ADMIN,
  UserRole.OPERATIONS,
  UserRole.SUPPORT,
  UserRole.FINANCE,
  UserRole.MODERATOR,
  UserRole.ONBOARDING,
  UserRole.VIEWER,
];

function isMembershipActive(membership) {
  if (!membership) return false;
  if (membership.status === 'REVOKED') return false;
  if (membership.status !== undefined && membership.status !== 'ACTIVE') return false;
  return true;
}

function getUserRoles(user) {
  if (!user) return [];
  const roles = [];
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

function hasAdminAccess(user) {
  if (!user) return false;
  const roles = getUserRoles(user);
  return roles.includes(UserRole.ADMIN) || ADMIN_STAFF_ROLES.some((r) => roles.includes(r));
}

module.exports = {
  UserRole,
  ADMIN_STAFF_ROLES,
  isMembershipActive,
  getUserRoles,
  hasAdminAccess,
};
