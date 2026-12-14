import React, { useMemo, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../../context/ThemeContext';
import { useToast } from '../../../context/ToastContext';
import { ThemeColors } from '../../../theme/palettes';
import { Typography } from '../../../theme/typography';
import { translate, pickLocalized } from '../../../i18n/translate';
import { formatDateOnly as formatDate, formatMoney as formatTzs } from '../../../utils/format';
import {
  PayoutSchedule,
  RestaurantBalance,
  RestaurantBalanceRepository,
} from '../../../repositories/restaurantBalance.repository';
import { PayMlohubModal } from './PayMlohubModal';

interface Props {
  balance: RestaurantBalance | null;
  loading: boolean;
  canEditSchedule: boolean;
  language: 'en' | 'sw';
  onUpdated: () => void;
}

export const RestaurantBalanceCard: React.FC<Props> = ({
  balance,
  loading,
  canEditSchedule,
  language,
  onUpdated,
}) => {
  const { colors } = useTheme();
  const { showToast } = useToast();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [savingSchedule, setSavingSchedule] = useState(false);
  const [showPayMlohub, setShowPayMlohub] = useState(false);

  if (loading && !balance) {
    return (
      <View style={styles.loadingCard}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }
  if (!balance) return null;

  const isOwed = balance.owed_to_mlohub_tzs > 0 && balance.available_tzs === 0;
  const formattedNextDate = formatDate(balance.next_payout_date, language);
  const headline = isOwed
    ? translate('restaurant.balance.youOweMlohub', language, {
        amount: formatTzs(balance.owed_to_mlohub_tzs),
      })
    : balance.available_tzs > 0
      ? translate('restaurant.balance.willPayYou', language, {
          amount: formatTzs(balance.available_tzs),
          date: formattedNextDate,
        })
      : translate('restaurant.balance.nothingDueYet', language, {
          amount: formatTzs(balance.pending_tzs),
        });

  const handleScheduleChange = async (schedule: PayoutSchedule) => {
    if (savingSchedule || schedule === balance.payout_schedule) return;
    setSavingSchedule(true);
    try {
      await RestaurantBalanceRepository.updatePayoutSchedule(
        balance.restaurant_id,
        schedule,
        balance.payout_weekday
      );
      showToast(translate('restaurant.balance.scheduleUpdated', language), 'success');
      onUpdated();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to update payout schedule';
      showToast(msg, 'error');
    } finally {
      setSavingSchedule(false);
    }
  };

  return (
    <View style={styles.card}>
      <View style={[styles.heroBanner, isOwed ? styles.heroDanger : styles.heroPrimary]}>
        <Ionicons
          name={isOwed ? 'alert-circle-outline' : 'wallet-outline'}
          size={22}
          color={isOwed ? colors.danger : colors.primary}
        />
        <Text style={[styles.heroText, isOwed && { color: colors.danger }]}>{headline}</Text>
        {balance.owed_to_mlohub_tzs > 0 ? (
          <TouchableOpacity style={styles.payNowBtn} onPress={() => setShowPayMlohub(true)}>
            <Text style={styles.payNowBtnText}>{translate('cash.portal.payMlohubNow', language)}</Text>
          </TouchableOpacity>
        ) : null}
      </View>

      <View style={styles.grid}>
        <View style={[styles.tile, { borderTopColor: colors.success }]}>
          <Text style={styles.tileLabel}>{translate('restaurant.balance.available', language)}</Text>
          <Text style={[styles.tileValue, { color: colors.success }]}>{formatTzs(balance.available_tzs)}</Text>
          <Text style={styles.tileDef}>
            {pickLocalized(language, balance.definitions.available_en, balance.definitions.available_sw)}
          </Text>
        </View>

        <View style={[styles.tile, { borderTopColor: colors.warning }]}>
          <Text style={styles.tileLabel}>{translate('restaurant.balance.pending', language)}</Text>
          <Text style={[styles.tileValue, { color: colors.warning }]}>{formatTzs(balance.pending_tzs)}</Text>
          <Text style={styles.tileDef}>
            {pickLocalized(language, balance.definitions.pending_en, balance.definitions.pending_sw)}
          </Text>
        </View>

        <View style={[styles.tile, { borderTopColor: colors.info }]}>
          <Text style={styles.tileLabel}>{translate('restaurant.balance.onHold', language)}</Text>
          <Text style={[styles.tileValue, { color: colors.info }]}>{formatTzs(balance.on_hold_tzs)}</Text>
          <Text style={styles.tileDef}>
            {pickLocalized(language, balance.definitions.on_hold_en, balance.definitions.on_hold_sw)}
          </Text>
        </View>

        <View style={[styles.tile, { borderTopColor: colors.danger }]}>
          <Text style={styles.tileLabel}>{translate('restaurant.balance.owedToMlohub', language)}</Text>
          <Text style={[styles.tileValue, { color: colors.danger }]}>{formatTzs(balance.owed_to_mlohub_tzs)}</Text>
          <Text style={styles.tileDef}>
            {pickLocalized(language, balance.definitions.owed_en, balance.definitions.owed_sw)}
          </Text>
        </View>
      </View>

      <View style={styles.footerRow}>
        <Text style={styles.minNote}>
          {translate('restaurant.balance.minPayoutNote', language, {
            amount: formatTzs(balance.min_payout_amount_tzs),
          })}
        </Text>

        {canEditSchedule ? (
          <View style={styles.scheduleGroup}>
            <Text style={styles.scheduleLabel}>{translate('restaurant.balance.scheduleLabel', language)}</Text>
            <View style={styles.scheduleToggle}>
              {(['DAILY', 'WEEKLY'] as const).map((sched) => {
                const active = balance.payout_schedule === sched;
                return (
                  <TouchableOpacity
                    key={sched}
                    disabled={savingSchedule}
                    style={[styles.schedBtn, active && styles.schedBtnActive]}
                    onPress={() => handleScheduleChange(sched)}
                  >
                    <Text style={[styles.schedBtnText, active && styles.schedBtnTextActive]}>
                      {sched === 'DAILY'
                        ? translate('restaurant.balance.daily', language)
                        : translate('restaurant.balance.weekly', language)}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
        ) : null}
      </View>

      <PayMlohubModal
        visible={showPayMlohub}
        restaurantId={balance.restaurant_id}
        owedTzs={balance.owed_to_mlohub_tzs}
        language={language}
        onClose={() => setShowPayMlohub(false)}
        onSuccess={onUpdated}
      />
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    loadingCard: {
      backgroundColor: colors.card,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 24,
      alignItems: 'center',
      marginBottom: 14,
    },
    card: {
      backgroundColor: colors.card,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 16,
      marginBottom: 16,
      gap: 14,
    },
    heroBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      padding: 12,
      borderRadius: 10,
      borderWidth: 1,
    },
    heroPrimary: {
      backgroundColor: colors.appBackground,
      borderColor: colors.primary,
    },
    heroDanger: {
      backgroundColor: colors.appBackground,
      borderColor: colors.danger,
    },
    heroText: {
      flex: 1,
      fontSize: Typography.heading3.fontSize,
      fontWeight: '800',
      color: colors.textPrimary,
    },
    payNowBtn: {
      backgroundColor: colors.danger,
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: 8,
    },
    payNowBtnText: {
      color: colors.white,
      fontSize: Typography.caption.fontSize,
      fontWeight: '800',
    },
    grid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 10,
    },
    tile: {
      flexGrow: 1,
      flexBasis: 150,
      backgroundColor: colors.appBackground,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: colors.border,
      borderTopWidth: 3,
      padding: 12,
      gap: 4,
    },
    tileLabel: {
      fontSize: Typography.caption.fontSize,
      fontWeight: '700',
      color: colors.textSecondary,
    },
    tileValue: {
      fontSize: Typography.heading2.fontSize,
      fontWeight: '800',
    },
    tileDef: {
      fontSize: Typography.metadata.fontSize,
      color: colors.textMuted,
      lineHeight: 15,
    },
    footerRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      justifyContent: 'space-between',
      alignItems: 'center',
      gap: 10,
      paddingTop: 4,
      borderTopWidth: 1,
      borderTopColor: colors.border,
    },
    minNote: {
      flex: 1,
      minWidth: 200,
      fontSize: Typography.caption.fontSize,
      color: colors.textSecondary,
    },
    scheduleGroup: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    scheduleLabel: {
      fontSize: Typography.caption.fontSize,
      fontWeight: '700',
      color: colors.textSecondary,
    },
    scheduleToggle: {
      flexDirection: 'row',
      borderRadius: 8,
      borderWidth: 1,
      borderColor: colors.border,
      overflow: 'hidden',
    },
    schedBtn: {
      paddingHorizontal: 12,
      paddingVertical: 6,
      backgroundColor: colors.card,
    },
    schedBtnActive: {
      backgroundColor: colors.primary,
    },
    schedBtnText: {
      fontSize: Typography.caption.fontSize,
      fontWeight: '700',
      color: colors.textSecondary,
    },
    schedBtnTextActive: {
      color: colors.white,
    },
  });
