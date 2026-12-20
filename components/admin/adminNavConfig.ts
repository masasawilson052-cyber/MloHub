import { Ionicons } from '@expo/vector-icons';
import { AdminPermission } from '../../types/auth';

export type AdminTabId =
  | 'OPERATIONS'
  | 'SERVICE_ZONES'
  | 'SUPPORT_INBOX'
  | 'APPLICATIONS'
  | 'RESTAURANTS'
  | 'VERIFICATION'
  | 'MODERATION'
  | 'PROMOTIONS'
  | 'TRUST_SIGNALS'
  | 'REPORTS'
  | 'PAYMENTS'
  | 'REFUNDS'
  | 'SETTLEMENTS'
  | 'ANALYTICS'
  | 'REFERRALS'
  | 'OFFER_REPORT'
  | 'NOTIFICATIONS'
  | 'USERS'
  | 'ADMIN_USERS'
  | 'AUDIT_LOGS'
  | 'PILOT'
  | 'HEALTH'
  | 'SETTINGS';

export interface AdminNavTab {
  id: AdminTabId;
  labelEn: string;
  labelSw: string;
  icon: keyof typeof Ionicons.glyphMap;
  badge?: number;
  superAdminOnly?: boolean;
  requiredPermission?: AdminPermission;
}

export interface AdminNavSection {
  titleEn: string;
  titleSw: string;
  items: AdminNavTab[];
}

export const ADMIN_NAV_SECTIONS: AdminNavSection[] = [
  {
    titleEn: 'OPERATIONS',
    titleSw: 'UENDESHAJI',
    items: [
      { id: 'OPERATIONS', labelEn: 'Operations', labelSw: 'Uendeshaji', icon: 'radio-outline', requiredPermission: 'ops.view' },
      { id: 'PILOT', labelEn: 'Pilot', labelSw: 'Majaribio', icon: 'rocket-outline', requiredPermission: 'ops.view' },
      { id: 'SERVICE_ZONES', labelEn: 'Service Zones', labelSw: 'Maeneo ya Huduma', icon: 'map-outline', requiredPermission: 'ops.view' },
      { id: 'SUPPORT_INBOX', labelEn: 'Support Inbox', labelSw: 'Kikasha cha Msaada', icon: 'mail-unread-outline', requiredPermission: 'support.view' },
    ],
  },
  {
    titleEn: 'MARKETPLACE GOVERNANCE',
    titleSw: 'UDHIBITI WA SOKO',
    items: [
      { id: 'APPLICATIONS', labelEn: 'Applications', labelSw: 'Maombi ya Migahawa', icon: 'document-text-outline', requiredPermission: 'restaurants.approve' },
      { id: 'RESTAURANTS', labelEn: 'Restaurants', labelSw: 'Migahawa Yote', icon: 'restaurant-outline', requiredPermission: 'restaurants.approve' },
      { id: 'VERIFICATION', labelEn: 'Verification & Freshness', labelSw: 'Uthibitisho & Ubora', icon: 'shield-checkmark-outline', requiredPermission: 'restaurants.approve' },
      { id: 'MODERATION', labelEn: 'Moderation', labelSw: 'Udhibiti wa Maoni', icon: 'eye-off-outline', requiredPermission: 'moderation.act' },
      { id: 'PROMOTIONS', labelEn: 'Promotions', labelSw: 'Ofa na Kampeni', icon: 'pricetag-outline', requiredPermission: 'promotions.manage' },
      { id: 'TRUST_SIGNALS', labelEn: 'Trust Signals', labelSw: 'Ishara za Uaminifu', icon: 'shield-outline', requiredPermission: 'support.view' },
      { id: 'REPORTS', labelEn: 'Customer Reports', labelSw: 'Ripoti za Wateja', icon: 'alert-circle-outline', requiredPermission: 'moderation.act' },
    ],
  },
  {
    titleEn: 'FINANCE & PAYOUTS',
    titleSw: 'FEDHA & MALIPO',
    items: [
      { id: 'PAYMENTS', labelEn: 'Payments Monitor', labelSw: 'Malipo ya Wateja', icon: 'card-outline', requiredPermission: 'finance.view' },
      { id: 'REFUNDS', labelEn: 'Refunds & Disputes', labelSw: 'Marejesho & Migogoro', icon: 'repeat-outline', requiredPermission: 'finance.view' },
      { id: 'SETTLEMENTS', labelEn: 'Settlements & Payouts', labelSw: 'Malipo ya Migahawa', icon: 'wallet-outline', requiredPermission: 'finance.view' },
    ],
  },
  {
    titleEn: 'GROWTH & INTELLIGENCE',
    titleSw: 'UKUAJI & TAKWIMU',
    items: [
      { id: 'ANALYTICS', labelEn: 'Search & Demand', labelSw: 'Takwimu za Utafutaji', icon: 'trending-up-outline', requiredPermission: 'ops.view' },
      { id: 'REFERRALS', labelEn: 'Referrals', labelSw: 'Rufaa za Wateja', icon: 'gift-outline', requiredPermission: 'support.view' },
      { id: 'OFFER_REPORT', labelEn: 'Offer Report', labelSw: 'Ripoti ya Ofa', icon: 'pricetags-outline', requiredPermission: 'promotions.manage' },
      { id: 'NOTIFICATIONS', labelEn: 'Announcements', labelSw: 'Matangazo ya Jukwaa', icon: 'megaphone-outline', requiredPermission: 'ops.act' },
    ],
  },
  {
    titleEn: 'SYSTEM & GOVERNANCE',
    titleSw: 'MFUMO & USALAMA',
    items: [
      { id: 'USERS', labelEn: 'Users & Roles', labelSw: 'Watumiaji & Majukumu', icon: 'people-outline', requiredPermission: 'support.view' },
      { id: 'ADMIN_USERS', labelEn: 'Admin Operators', labelSw: 'Wasimamizi Wakuu', icon: 'key-outline', superAdminOnly: true, requiredPermission: 'staff.manage' },
      { id: 'AUDIT_LOGS', labelEn: 'Audit Trail', labelSw: 'Kumbukumbu ya Ulinzi', icon: 'list-outline', requiredPermission: 'audit.view' },
      { id: 'HEALTH', labelEn: 'System Health', labelSw: 'Hali ya Mfumo', icon: 'pulse-outline', requiredPermission: 'ops.view' },
      { id: 'SETTINGS', labelEn: 'Platform Settings', labelSw: 'Mipangilio ya Jukwaa', icon: 'settings-outline', requiredPermission: 'settings.edit' },
    ],
  },
];

export const ADMIN_NAV_ITEMS: AdminNavTab[] = ADMIN_NAV_SECTIONS.flatMap((s) => s.items);
export const VALID_ADMIN_TABS: AdminTabId[] = ADMIN_NAV_ITEMS.map((i) => i.id);

export function resolvePermittedAdminTab(
  currentTab: AdminTabId,
  hasPermission: (perm?: AdminPermission) => boolean
): AdminTabId {
  const currentMeta = ADMIN_NAV_ITEMS.find((i) => i.id === currentTab);
  if (!currentMeta?.requiredPermission || hasPermission(currentMeta.requiredPermission)) {
    return currentTab;
  }
  return ADMIN_NAV_ITEMS.find((i) => hasPermission(i.requiredPermission))?.id ?? currentTab;
}
