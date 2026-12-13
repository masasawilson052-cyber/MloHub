import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../../context/ThemeContext';
import { useThemedStyles } from '../../../hooks/useThemedStyles';
import { ThemeColors } from '../../../theme/palettes';
import { Spacing } from '../../../theme/spacing';
import { Radii } from '../../../theme/radius';
import { Typography } from '../../../theme/typography';
import { translate } from '../../../i18n/translate';
import { MenuItem } from '../../../types/domain';

export interface MenuCompletenessCardProps {
  items: MenuItem[];
  pricesConfirmedAt?: string | null;
  language: 'en' | 'sw';
}

export const MenuCompletenessCard: React.FC<MenuCompletenessCardProps> = ({
  items,
  pricesConfirmedAt,
  language,
}) => {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);

  if (items.length === 0) return null;

  const withPhotos = items.filter((i) => Boolean(i.imageUrl)).length;
  const withDesc = items.filter((i) => Boolean((i.descriptionEn || i.description || i.descriptionSw || '').trim())).length;
  const photoPct = Math.round((withPhotos / items.length) * 100);
  const descPct = Math.round((withDesc / items.length) * 100);
  const pricesDone = Boolean(pricesConfirmedAt);
  const score = Math.round((photoPct + descPct + (pricesDone ? 100 : 0)) / 3);

  return (
    <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <View style={styles.topRow}>
        <View style={styles.titleRow}>
          <Ionicons name="sparkles-outline" size={18} color={colors.primary} />
          <Text style={[styles.title, { color: colors.textPrimary }]}>
            {translate('portal.menu.completenessTitle', language)}
          </Text>
        </View>
        <Text style={[styles.score, { color: score >= 80 ? colors.success : colors.primary }]}>
          {`${score}%`}
        </Text>
      </View>

      <View style={styles.pillsRow}>
        <Text style={[styles.pillText, { color: colors.textSecondary }]}>
          {`${translate('portal.menu.completenessPhotos', language)}: ${photoPct}%`}
        </Text>
        <Text style={[styles.pillText, { color: colors.textSecondary }]}>
          {`${translate('portal.menu.completenessDesc', language)}: ${descPct}%`}
        </Text>
        <Text style={[styles.pillText, { color: pricesDone ? colors.success : colors.warning }]}>
          {`${translate('portal.menu.completenessPrices', language)}: ${pricesDone ? 'OK' : '—'}`}
        </Text>
      </View>

      <Text style={[styles.tip, { color: colors.textMuted }]}>
        {translate('portal.menu.photoTips', language)}
      </Text>
    </View>
  );
};

const createStyles = (_colors: ThemeColors) =>
  StyleSheet.create({
    card: { padding: Spacing.md, borderRadius: Radii.md, borderWidth: 1, gap: 6, marginBottom: Spacing.sm },
    topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    titleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    title: { fontSize: Typography.bodySmall.fontSize, fontWeight: '800' },
    score: { fontSize: Typography.body.fontSize, fontWeight: '800' },
    pillsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.md },
    pillText: { fontSize: Typography.caption.fontSize, fontWeight: '700' },
    tip: { fontSize: Typography.caption.fontSize },
  });
