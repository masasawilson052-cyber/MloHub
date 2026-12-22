import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { Radii } from '../../theme/radius';
import { Spacing } from '../../theme/spacing';
import { Typography } from '../../theme/typography';
import { formatTzs } from '../../utils/formatters';
import { Card } from '../ui/Card';
import { Icon } from '../ui/Icon';
import { DeletionPreviewData } from './profileHelpers';

export interface DeletionPreviewProps {
  preview: DeletionPreviewData;
}

export const DeletionPreview: React.FC<DeletionPreviewProps> = ({ preview }) => {
  const { colors } = useTheme();
  const { t } = useLanguage();

  return (
    <View style={styles.container}>
      {preview.blocked ? (
        <Card
          variant="outlined"
          padding="md"
          style={[styles.card, { borderColor: colors.error, backgroundColor: colors.dangerSoft }]}
        >
          <View style={styles.row}>
            <Icon name="warning" size={18} color={colors.error} />
            <Text style={[styles.title, { color: colors.error }]}>
              {t('deletePreviewBlockedTitle')}
            </Text>
          </View>
          <Text style={[styles.body, { color: colors.textPrimary }]}>
            {t('deletePreviewBlockedBody')}
          </Text>
        </Card>
      ) : null}

      {preview.refundsInProgressCount > 0 ? (
        <Card
          variant="outlined"
          padding="md"
          style={[styles.card, { borderColor: colors.warning, backgroundColor: colors.warningSoft }]}
        >
          <View style={styles.row}>
            <Icon name="clock" size={18} color={colors.warning} />
            <Text style={[styles.title, { color: colors.warning }]}>
              {t('deletePreviewRefundTitle')}
            </Text>
          </View>
          <Text style={[styles.body, { color: colors.textPrimary }]}>
            {t('deletePreviewRefundBody', {
              count: preview.refundsInProgressCount,
              amount: formatTzs(preview.refundsTotalTzs),
            })}
          </Text>
        </Card>
      ) : null}

      <Card variant="outlined" padding="md" style={styles.card}>
        <Text style={[styles.title, { color: colors.textPrimary }]}>
          {t('deletePreviewDeletedTitle')}
        </Text>
        <Text style={[styles.body, { color: colors.textSecondary }]}>
          {t('deletePreviewDeletedBody')}
        </Text>
      </Card>

      <Card variant="outlined" padding="md" style={styles.card}>
        <Text style={[styles.title, { color: colors.textPrimary }]}>
          {t('deletePreviewKeptTitle')}
        </Text>
        <Text style={[styles.body, { color: colors.textSecondary }]}>
          {t('deletePreviewKeptBody')}
        </Text>
      </Card>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    gap: Spacing.sm,
  },
  card: {
    borderRadius: Radii.lg,
    gap: Spacing.xs,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
  title: {
    ...Typography.label,
  },
  body: {
    ...Typography.body,
  },
});
