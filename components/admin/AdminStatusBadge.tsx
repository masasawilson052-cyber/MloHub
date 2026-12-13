import { pickLocalized } from '../../i18n/translate';
import React from 'react';
import { StatusBadge, StatusBadgeTone } from '../ui/StatusBadge';
import { useLanguage } from '../../context/LanguageContext';

export interface AdminStatusMeta {
  tone: StatusBadgeTone;
  labelEn: string;
  labelSw: string;
}

/**
 * Single canonical StatusBadge map across the entire Admin Console (Prompt P2-5).
 */
export const ADMIN_STATUS_MAP: Record<string, AdminStatusMeta> = {
  // Orders & kitchen
  PENDING: { tone: 'warning', labelEn: 'Pending', labelSw: 'Inasubiri' },
  ACCEPTED: { tone: 'info', labelEn: 'Accepted', labelSw: 'Imekubaliwa' },
  PREPARING: { tone: 'info', labelEn: 'Preparing', labelSw: 'Inaandaliwa' },
  READY: { tone: 'success', labelEn: 'Ready', labelSw: 'Tayari' },
  OUT_FOR_DELIVERY: { tone: 'info', labelEn: 'On the way', labelSw: 'Njiani' },
  COMPLETED: { tone: 'success', labelEn: 'Completed', labelSw: 'Imekamilika' },
  DELIVERED: { tone: 'success', labelEn: 'Delivered', labelSw: 'Imefikishwa' },
  CANCELLED: { tone: 'danger', labelEn: 'Cancelled', labelSw: 'Imeghairiwa' },
  REJECTED: { tone: 'danger', labelEn: 'Rejected', labelSw: 'Imekataliwa' },

  // Applications & onboarding
  DRAFT: { tone: 'neutral', labelEn: 'Draft', labelSw: 'Rasimu' },
  SUBMITTED: { tone: 'warning', labelEn: 'Submitted', labelSw: 'Imetumwa' },
  UNDER_REVIEW: { tone: 'info', labelEn: 'Under review', labelSw: 'Inakaguliwa' },
  CHANGES_REQUESTED: { tone: 'warning', labelEn: 'Changes requested', labelSw: 'Marekebisho' },
  APPROVED: { tone: 'success', labelEn: 'Approved', labelSw: 'Imeidhinishwa' },
  LIVE: { tone: 'success', labelEn: 'Live', labelSw: 'Hewa' },
  SUSPENDED: { tone: 'danger', labelEn: 'Suspended', labelSw: 'Imesimamishwa' },

  // Payments, refunds & payouts
  SUCCESS: { tone: 'success', labelEn: 'Paid', labelSw: 'Imelipwa' },
  PAID: { tone: 'success', labelEn: 'Paid', labelSw: 'Imelipwa' },
  FAILED: { tone: 'danger', labelEn: 'Failed', labelSw: 'Imeshindikana' },
  REFUNDED: { tone: 'info', labelEn: 'Refunded', labelSw: 'Imerudishwa' },
  PENDING_APPROVAL: { tone: 'warning', labelEn: 'Pending approval', labelSw: 'Inasubiri idhini' },
  PROCESSING: { tone: 'info', labelEn: 'Processing', labelSw: 'Inachakatwa' },

  // Restaurant operational mode & health
  OPEN: { tone: 'success', labelEn: 'Open', labelSw: 'Wazi' },
  BUSY: { tone: 'warning', labelEn: 'Busy', labelSw: 'Shughuli nyingi' },
  PAUSED: { tone: 'warning', labelEn: 'Paused', labelSw: 'Imesitishwa' },
  CLOSED: { tone: 'neutral', labelEn: 'Closed', labelSw: 'Imefungwa' },
  GOOD: { tone: 'success', labelEn: 'Good', labelSw: 'Nzuri' },
  WATCH: { tone: 'info', labelEn: 'Watch', labelSw: 'Angalia' },
  AT_RISK: { tone: 'warning', labelEn: 'At risk', labelSw: 'Hatarini' },
  REVIEW: { tone: 'danger', labelEn: 'Review', labelSw: 'Ukaguzi' },
};

export interface AdminStatusBadgeProps {
  status: string | null | undefined;
  size?: 'sm' | 'md';
}

export const AdminStatusBadge: React.FC<AdminStatusBadgeProps> = ({ status, size = 'sm' }) => {
  const { language } = useLanguage();
  const key = String(status || 'PENDING').toUpperCase();
  const meta = ADMIN_STATUS_MAP[key] || {
    tone: 'neutral' as StatusBadgeTone,
    labelEn: key.replace(/_/g, ' '),
    labelSw: key.replace(/_/g, ' '),
  };
  const label = pickLocalized(language, meta.labelEn, meta.labelSw);
  return <StatusBadge label={label} tone={meta.tone} size={size} />;
};
