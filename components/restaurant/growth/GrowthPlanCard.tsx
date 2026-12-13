import { Typography } from '../../../theme/typography';
import React, { useState } from 'react';
import { View, Text, TouchableOpacity, Linking, Share, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Radii } from '../../../constants/theme';
import { ThemeColors } from '../../../theme/palettes';
import { RestaurantGrowthPlan } from '../../../types/domain';
import { GrowthRepository } from '../../../repositories/growth.repository';
import { useToast } from '../../../context/ToastContext';
import { translate } from '../../../i18n/translate';

interface Props {
  restaurantName: string;
  growthPlan: RestaurantGrowthPlan | null;
  language: 'en' | 'sw';
  colors: ThemeColors;
  onRefresh: () => Promise<void>;
}

export const GrowthPlanCard: React.FC<Props> = ({
  restaurantName,
  growthPlan,
  language,
  colors,
  onRefresh,
}) => {
  const isSw = language === 'sw';
  const { showToast } = useToast();
  const [sharing, setSharing] = useState(false);
  const [expanded, setExpanded] = useState(false);

  if (!growthPlan || !growthPlan.launchedAt) return null;
  // Show during the 30-day new-store window (or until all 7 tasks are done)
  if (!growthPlan.isNew && growthPlan.completedCount >= growthPlan.totalTasks) return null;

  const pct = Math.round((growthPlan.completedCount / Math.max(1, growthPlan.totalTasks)) * 100);
  const baseUrl = (process.env.EXPO_PUBLIC_APP_URL || 'https://mlohub.app').replace(/\/+$/, '');
  const publicShopUrl = `${baseUrl}/restaurant/${encodeURIComponent(growthPlan.restaurantId)}`;

  const handleShareWhatsApp = async () => {
    setSharing(true);
    try {
      const msg = translate("restaurant.growthPlan.orderFreshFoodFrom", isSw ? 'sw' : 'en', { v0: restaurantName, v1: publicShopUrl });
      const waUrl = `https://wa.me/?text=${encodeURIComponent(msg)}`;
      const canOpenWa = await Linking.canOpenURL(waUrl).catch(() => false);
      if (canOpenWa) {
        await Linking.openURL(waUrl);
      } else {
        await Share.share({ message: msg, url: publicShopUrl });
      }
      await GrowthRepository.markShopLinkShared(growthPlan.restaurantId);
      await onRefresh();
      showToast({
        message: translate("restaurant.growthPlan.shopLinkShared", isSw ? 'sw' : 'en'),
        type: 'success',
      });
    } catch (err: any) {
      showToast({
        message: err?.message || (translate("restaurant.growthPlan.couldNotShareLink", isSw ? 'sw' : 'en')),
        type: 'error',
      });
    } finally {
      setSharing(false);
    }
  };

  return (
    <View
      style={{
        backgroundColor: colors.card,
        borderRadius: Radii.lg,
        borderWidth: 1,
        borderColor: colors.border,
        padding: 14,
        marginHorizontal: 16,
        marginTop: 12,
        gap: 10,
      }}
    >
      {/* Header — collapsed by default to one progress row ("5 of 7 done") */}
      <TouchableOpacity
        onPress={() => setExpanded((prev) => !prev)}
        activeOpacity={0.75}
        accessibilityRole="button"
        accessibilityLabel={translate("restaurant.growthPlan.30DaysToSuccess", isSw ? 'sw' : 'en')}
        style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}
      >
        <View style={{ flex: 1 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Ionicons name="sparkles" size={16} color={colors.primary} />
            <Text style={{ fontSize: Typography.body.fontSize, fontWeight: '800', color: colors.textPrimary }}>
              {translate("restaurant.growthPlan.30DaysToSuccess", isSw ? 'sw' : 'en')}
            </Text>
          </View>
          <Text style={{ fontSize: Typography.caption.fontSize, color: colors.textSecondary, marginTop: 2 }}>
            {translate('portal.growth.collapsedSummary', isSw ? 'sw' : 'en', {
              done: growthPlan.completedCount,
              total: growthPlan.totalTasks,
            })}
          </Text>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <View style={{ backgroundColor: colors.primarySoft, paddingHorizontal: 10, paddingVertical: 5, borderRadius: Radii.full }}>
            <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '800', color: colors.primary }}>
              {growthPlan.completedCount}/{growthPlan.totalTasks}
            </Text>
          </View>
          <Ionicons
            name={expanded ? 'chevron-up' : 'chevron-down'}
            size={18}
            color={colors.textMuted}
          />
        </View>
      </TouchableOpacity>

      {/* Progress Bar */}
      <View style={{ height: 7, backgroundColor: colors.surfaceInteractive, borderRadius: 999, overflow: 'hidden' }}>
        <View style={{ height: '100%', width: `${pct}%`, backgroundColor: pct >= 100 ? colors.success : colors.primary }} />
      </View>

      {expanded && (
        <>
      {/* Boost Status Notice */}
      {growthPlan.isNew && !growthPlan.boostEligible && growthPlan.boostRemovalReason && (
        <View style={{ backgroundColor: colors.warningSoft, borderRadius: Radii.sm, padding: 8, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Ionicons name="warning-outline" size={16} color={colors.warning} />
          <Text style={{ flex: 1, fontSize: Typography.caption.fontSize, color: colors.textPrimary, fontWeight: '600' }}>
            {growthPlan.boostRemovalReason === 'LOW_RATING'
              ? translate("restaurant.growthPlan.discoveryBoostPausedBecause", isSw ? 'sw' : 'en')
              : translate("restaurant.growthPlan.discoveryBoostPausedToday", isSw ? 'sw' : 'en')}
          </Text>
        </View>
      )}

      {/* Task List */}
      <View style={{ gap: 8 }}>
        {growthPlan.tasks.map((task) => {
          const isShareTask = task.key === 'share_shop_link';
          return (
            <View
              key={task.key}
              style={{
                flexDirection: 'row',
                alignItems: 'flex-start',
                gap: 10,
                backgroundColor: task.completed ? colors.successSoft : colors.surface,
                borderRadius: Radii.md,
                padding: 10,
                borderWidth: 1,
                borderColor: task.completed ? colors.success : colors.border,
              }}
            >
              <Ionicons
                name={task.completed ? 'checkmark-circle' : 'ellipse-outline'}
                size={20}
                color={task.completed ? colors.success : colors.textMuted}
                style={{ marginTop: 1 }}
              />
              <View style={{ flex: 1, gap: 2 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                  <Text
                    style={{
                      flex: 1,
                      fontSize: Typography.bodySmall.fontSize,
                      fontWeight: '700',
                      color: colors.textPrimary,
                      textDecorationLine: task.completed ? 'line-through' : 'none',
                    }}
                  >
                    {isSw ? task.titleSw : task.titleEn}
                  </Text>
                  <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '800', color: task.completed ? colors.success : colors.textSecondary }}>
                    {task.unit === '%'
                      ? `${task.current}%/${task.target}%`
                      : task.unit === 'missed'
                      ? `${task.current}`
                      : `${task.current}/${task.target}`}
                  </Text>
                </View>
                <Text style={{ fontSize: Typography.caption.fontSize, color: colors.textSecondary, lineHeight: 16 }}>
                  {isSw ? task.whySw : task.whyEn}
                </Text>
                {isShareTask && !task.completed && (
                  <TouchableOpacity
                    style={{
                      marginTop: 6,
                      alignSelf: 'flex-start',
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 6,
                      backgroundColor: colors.success,
                      paddingHorizontal: 12,
                      paddingVertical: 7,
                      borderRadius: Radii.sm,
                    }}
                    onPress={() => void handleShareWhatsApp()}
                    disabled={sharing}
                  >
                    {sharing ? (
                      <ActivityIndicator size="small" color={colors.white} />
                    ) : (
                      <>
                        <Ionicons name="logo-whatsapp" size={15} color={colors.white} />
                        <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '800', color: colors.white }}>
                          {translate("restaurant.growthPlan.shareOnWhatsapp", isSw ? 'sw' : 'en')}
                        </Text>
                      </>
                    )}
                  </TouchableOpacity>
                )}
              </View>
            </View>
          );
        })}
      </View>
        </>
      )}
    </View>
  );
};
