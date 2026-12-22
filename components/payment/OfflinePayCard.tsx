import React, { useMemo } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { ThemeColors } from '../../theme/palettes';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Typography } from '../../theme/typography';
import { formatMoney } from '../../utils/format';
import { Button, Icon } from '../ui';

export interface OfflinePayCardProps {
  isOffline: boolean;
  needsBackOnlineConfirm: boolean;
  amountTzs: number;
  onConfirmAfterReconnect?: () => void;
}

export const OfflinePayCard: React.FC<OfflinePayCardProps> = ({
  isOffline,
  needsBackOnlineConfirm,
  amountTzs,
  onConfirmAfterReconnect,
}) => {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const styles = useMemo(() => createStyles(colors), [colors]);

  if (!isOffline && !needsBackOnlineConfirm) return null;

  if (isOffline) {
    return (
      <View style={styles.card}>
        <View style={styles.headerRow}>
          <Icon name="warning" size={18} color={colors.warning} />
          <Text style={styles.title}>{t('payOffTitle')}</Text>
        </View>
        <Text style={styles.body}>{t('payOffBody')}</Text>
        <View style={styles.disabledBtn}>
          <ActivityIndicator size="small" color={colors.textMuted} />
          <Text style={styles.disabledBtnText}>{t('payOffButton')}</Text>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.card}>
      <Text style={styles.title}>
        {t('payOffBackOnlineConfirm').replace('{amount}', formatMoney(amountTzs))}
      </Text>
      {onConfirmAfterReconnect ? (
        <View style={styles.btnWrap}>
          <Button
            title={t('checkoutPayWithMethod')
              .replace('{total}', formatMoney(amountTzs))
              .replace('{method}', '')
              .trim()}
            onPress={onConfirmAfterReconnect}
            variant="primary"
            fullWidth
          />
        </View>
      ) : null}
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    card: {
      backgroundColor: colors.card,
      borderRadius: Radii.lg,
      borderWidth: 1,
      borderColor: colors.warning,
      padding: Spacing.md,
      marginBottom: Spacing.md,
    },
    headerRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: Spacing.xs },
    title: { ...Typography.heading3, color: colors.textPrimary, flex: 1 },
    body: { ...Typography.bodySmall, color: colors.textSecondary, marginBottom: Spacing.md },
    disabledBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      height: 46,
      borderRadius: Radii.md,
      backgroundColor: colors.surfaceMuted,
    },
    disabledBtnText: { ...Typography.bodySemiBold, color: colors.textMuted },
    btnWrap: { marginTop: Spacing.sm },
  });
