import React from 'react';
import { Text, View } from 'react-native';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { Spacing } from '../../theme/spacing';
import { formatTimeOnly } from '../../utils/format';
import { Icon } from '../ui/Icon';

export interface OfflineOrdersBannerProps {
  isOnline: boolean;
  lastUpdated: Date;
}

export const OfflineOrdersBanner: React.FC<OfflineOrdersBannerProps> = ({
  isOnline,
  lastUpdated,
}) => {
  const { t } = useLanguage();
  const { colors } = useTheme();
  if (isOnline) return null;

  return (
    <View
      style={{
        marginHorizontal: Spacing.md,
        marginBottom: Spacing.xs,
        paddingHorizontal: Spacing.sm,
        paddingVertical: Spacing.xs,
        borderRadius: 10,
        backgroundColor: colors.warningSoft,
        borderWidth: 1,
        borderColor: colors.warning,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
      }}
    >
      <Icon name="wifiOff" size={16} color={colors.warning} />
      <Text style={{ color: colors.textPrimary, flex: 1 }}>
        {t('common.orders.offlineLastUpdated', { time: formatTimeOnly(lastUpdated) })}
      </Text>
    </View>
  );
};
