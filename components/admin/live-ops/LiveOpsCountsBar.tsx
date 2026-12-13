import { Typography } from '../../../theme/typography';
import React from 'react';
import { View, Text, ScrollView } from 'react-native';
import { Radii } from '../../../constants/theme';
import { ThemeColors } from '../../../theme/palettes';
import { LiveOpsCounts } from '../../../repositories/adminLiveOps.repository';
import { translate } from '../../../i18n/translate';

interface Props {
  counts: LiveOpsCounts;
  language: 'en' | 'sw';
  colors: ThemeColors;
}

export const LiveOpsCountsBar: React.FC<Props> = ({ counts, language, colors }) => {
  const isSw = language === 'sw';
  const tiles = [
    {
      key: 'pay',
      label: translate("admin.liveOpsCounts.waitingPayment", isSw ? 'sw' : 'en'),
      value: counts.waitingForPayment,
      accent: counts.waitingForPayment > 0 ? colors.warning : colors.textSecondary,
      bg: counts.waitingForPayment > 0 ? colors.warningSoft : colors.card,
    },
    {
      key: 'rest',
      label: translate("admin.liveOpsCounts.waitingRestaurant", isSw ? 'sw' : 'en'),
      value: counts.waitingForRestaurant,
      accent: counts.waitingForRestaurant > 0 ? colors.danger : colors.textSecondary,
      bg: counts.waitingForRestaurant > 0 ? colors.dangerSoft : colors.card,
    },
    {
      key: 'cook',
      label: translate("admin.liveOpsCounts.cooking", isSw ? 'sw' : 'en'),
      value: counts.cooking,
      accent: colors.info,
      bg: colors.infoSoft,
    },
    {
      key: 'ready',
      label: translate("admin.liveOpsCounts.ready", isSw ? 'sw' : 'en'),
      value: counts.ready,
      accent: colors.primary,
      bg: colors.primarySoft,
    },
    {
      key: 'way',
      label: translate("admin.liveOpsCounts.onTheWay", isSw ? 'sw' : 'en'),
      value: counts.onTheWay,
      accent: colors.primary,
      bg: colors.card,
    },
    {
      key: 'done',
      label: translate("admin.liveOpsCounts.completedToday", isSw ? 'sw' : 'en'),
      value: counts.completedToday,
      accent: colors.success,
      bg: colors.successSoft,
    },
    {
      key: 'canc',
      label: translate("admin.liveOpsCounts.cancelledToday", isSw ? 'sw' : 'en'),
      value: counts.cancelledToday,
      accent: counts.cancelledToday > 0 ? colors.danger : colors.textMuted,
      bg: colors.card,
    },
  ];

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={{ gap: 8, paddingHorizontal: 16, paddingVertical: 4 }}
    >
      {tiles.map((t) => (
        <View
          key={t.key}
          style={{
            minWidth: 112,
            backgroundColor: t.bg,
            borderRadius: Radii.md,
            borderWidth: 1,
            borderColor: colors.border,
            paddingHorizontal: 12,
            paddingVertical: 10,
            gap: 2,
          }}
        >
          <Text style={{ fontSize: Typography.heading.fontSize, fontWeight: '900', color: t.accent }}>{t.value}</Text>
          <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '700', color: colors.textSecondary }} numberOfLines={1}>
            {t.label}
          </Text>
        </View>
      ))}
    </ScrollView>
  );
};
