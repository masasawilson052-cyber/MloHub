import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { Radii } from '../../theme/radius';
import { Spacing } from '../../theme/spacing';
import { Typography } from '../../theme/typography';
import { Card } from '../ui/Card';
import { Icon } from '../ui/Icon';
import { formatMaskedPhone, getInitials } from './profileHelpers';

export interface ProfileHeaderCardProps {
  name?: string | null;
  phone?: string | null;
  isPhoneVerified?: boolean;
  onEdit: () => void;
}

export const ProfileHeaderCard: React.FC<ProfileHeaderCardProps> = ({
  name,
  phone,
  isPhoneVerified = false,
  onEdit,
}) => {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const initials = getInitials(name);
  const maskedPhone = formatMaskedPhone(phone);

  return (
    <Card variant="outlined" padding="md" style={styles.card}>
      <View style={styles.row}>
        <View style={[styles.avatar, { backgroundColor: colors.primarySoft }]}>
          <Text style={[styles.initials, { color: colors.primary }]}>{initials}</Text>
        </View>

        <View style={styles.info}>
          <Text style={[styles.name, { color: colors.textPrimary }]} numberOfLines={1}>
            {name || t('profileTitle')}
          </Text>
          {maskedPhone ? (
            <Text style={[styles.phone, { color: colors.textSecondary }]} numberOfLines={1}>
              {maskedPhone}
            </Text>
          ) : null}
          {isPhoneVerified ? (
            <View style={[styles.verifiedChip, { backgroundColor: colors.successSoft }]}>
              <Icon name="check" size={12} color={colors.success} />
              <Text style={[styles.verifiedText, { color: colors.success }]}>
                {t('profilePhoneVerifiedChip')}
              </Text>
            </View>
          ) : null}
        </View>

        <TouchableOpacity
          onPress={onEdit}
          style={[styles.editBtn, { borderColor: colors.border, backgroundColor: colors.surfaceMuted }]}
          accessibilityRole="button"
        >
          <Text style={[styles.editText, { color: colors.textPrimary }]}>
            {t('profileEditButton')}
          </Text>
        </TouchableOpacity>
      </View>
    </Card>
  );
};

const styles = StyleSheet.create({
  card: {
    borderRadius: Radii.lg,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
  },
  avatar: {
    width: 56,
    height: 56,
    borderRadius: Radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  initials: {
    ...Typography.heading,
  },
  info: {
    flex: 1,
    gap: 3,
  },
  name: {
    ...Typography.title,
  },
  phone: {
    ...Typography.body,
  },
  verifiedChip: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 2,
    borderRadius: Radii.pill,
    marginTop: 2,
  },
  verifiedText: {
    ...Typography.caption,
  },
  editBtn: {
    borderRadius: Radii.pill,
    borderWidth: 1,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.xs,
  },
  editText: {
    ...Typography.label,
  },
  guestCard: {
    borderRadius: Radii.lg,
    gap: Spacing.sm,
  },
  guestTitle: {
    ...Typography.title,
  },
  guestBody: {
    ...Typography.body,
  },
  guestCta: {
    borderRadius: Radii.md,
    paddingVertical: Spacing.md,
    alignItems: 'center',
    marginTop: Spacing.xs,
  },
  guestCtaText: {
    ...Typography.label,
  },
  guestHint: {
    ...Typography.caption,
    textAlign: 'center',
  },
});

export const SignedOutProfileCard: React.FC<{ onContinue: () => void }> = ({ onContinue }) => {
  const { colors } = useTheme();
  const { t } = useLanguage();
  return (
    <Card variant="outlined" padding="lg" style={styles.guestCard}>
      <Text style={[styles.guestTitle, { color: colors.textPrimary }]}>
        {t('profileSignedOutTitle')}
      </Text>
      <Text style={[styles.guestBody, { color: colors.textSecondary }]}>
        {t('profileSignedOutBody')}
      </Text>
      <TouchableOpacity
        onPress={onContinue}
        style={[styles.guestCta, { backgroundColor: colors.primary }]}
        accessibilityRole="button"
      >
        <Text style={[styles.guestCtaText, { color: colors.textInverse }]}>
          {t('profileSignedOutCta')}
        </Text>
      </TouchableOpacity>
      <Text style={[styles.guestHint, { color: colors.textMuted }]}>
        {t('profileSignedOutHint')}
      </Text>
    </Card>
  );
};
