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

export interface KitchenOnlineCardProps {
  kitchenOnline: boolean;
  onlineDevicesCount: number;
  language: 'en' | 'sw';
}

export const KitchenOnlineCard: React.FC<KitchenOnlineCardProps> = ({
  kitchenOnline,
  onlineDevicesCount,
  language,
}) => {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);

  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: kitchenOnline ? colors.successSoft : colors.warningSoft,
          borderColor: kitchenOnline ? colors.success : colors.warning,
        },
      ]}
      testID="kitchen-online-card"
    >
      <View
        style={[
          styles.dotWrap,
          { backgroundColor: kitchenOnline ? colors.success : colors.warning },
        ]}
      >
        <Ionicons
          name={kitchenOnline ? 'radio-outline' : 'alert-circle-outline'}
          size={18}
          color={colors.onPrimary}
        />
      </View>
      <View style={styles.textCol}>
        <Text style={[styles.title, { color: colors.textPrimary }]}>
          {kitchenOnline
            ? translate('portal.home.kitchenOnlineTitle', language)
            : translate('portal.home.kitchenOfflineTitle', language)}
        </Text>
        <Text style={[styles.desc, { color: colors.textSecondary }]}>
          {kitchenOnline
            ? translate('portal.home.kitchenOnlineDesc', language, { count: String(Math.max(1, onlineDevicesCount)) })
            : translate('portal.home.kitchenOfflineDesc', language)}
        </Text>
      </View>
    </View>
  );
};

const createStyles = (_colors: ThemeColors) =>
  StyleSheet.create({
    card: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.sm,
      marginHorizontal: Spacing.md,
      marginTop: Spacing.sm,
      padding: Spacing.md,
      borderRadius: Radii.md,
      borderWidth: 1,
    },
    dotWrap: {
      width: 36,
      height: 36,
      borderRadius: Radii.full,
      alignItems: 'center',
      justifyContent: 'center',
    },
    textCol: { flex: 1, gap: 2 },
    title: { fontSize: Typography.bodySmall.fontSize, fontWeight: '800' },
    desc: { fontSize: Typography.caption.fontSize },
  });
