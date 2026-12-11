import React, { useState } from 'react';
import { View, Text, TouchableOpacity, Linking, Share, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Radii } from '../../../constants/theme';
import { ThemeColors } from '../../../theme/palettes';
import { RestaurantGrowthPlan } from '../../../types/domain';
import { GrowthRepository } from '../../../repositories/growth.repository';
import { useToast } from '../../../context/ToastContext';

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

  if (!growthPlan || !growthPlan.launchedAt) return null;
  // Show during the 30-day new-store window (or until all 7 tasks are done)
  if (!growthPlan.isNew && growthPlan.completedCount >= growthPlan.totalTasks) return null;

  const pct = Math.round((growthPlan.completedCount / Math.max(1, growthPlan.totalTasks)) * 100);
  const baseUrl = (process.env.EXPO_PUBLIC_APP_URL || 'https://mlohub.app').replace(/\/+$/, '');
  const publicShopUrl = `${baseUrl}/restaurant/${encodeURIComponent(growthPlan.restaurantId)}`;

  const handleShareWhatsApp = async () => {
    setSharing(true);
    try {
      const msg = isSw
        ? `Karibu ${restaurantName} kwenye MloHub! Agiza chakula chako hapa: ${publicShopUrl}`
        : `Order fresh food from ${restaurantName} on MloHub: ${publicShopUrl}`;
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
        message: isSw ? 'Kiungo cha duka kimeshirikiwa!' : 'Shop link shared!',
        type: 'success',
      });
    } catch (err: any) {
      showToast({
        message: err?.message || (isSw ? 'Imeshindwa kushiriki kiungo.' : 'Could not share link.'),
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
      {/* Header */}
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
        <View style={{ flex: 1 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Ionicons name="sparkles" size={16} color={colors.primary} />
            <Text style={{ fontSize: 15, fontWeight: '800', color: colors.textPrimary }}>
              {isSw ? 'Siku 30 za mafanikio' : '30 days to success'}
            </Text>
          </View>
          <Text style={{ fontSize: 12, color: colors.textSecondary, marginTop: 2 }}>
            {growthPlan.isNew
              ? isSw
                ? `Siku ${growthPlan.daysRemaining} zimebaki za 0% kamisheni na lebo ya "Mpya"`
                : `${growthPlan.daysRemaining} days left of 0% commission & "New" exposure`
              : isSw
              ? 'Kamilisha hatua zilizobaki kuongeza oda zako'
              : 'Finish the remaining tasks to keep growing your orders'}
          </Text>
        </View>
        <View style={{ backgroundColor: colors.primarySoft, paddingHorizontal: 10, paddingVertical: 5, borderRadius: Radii.full }}>
          <Text style={{ fontSize: 12, fontWeight: '800', color: colors.primary }}>
            {growthPlan.completedCount}/{growthPlan.totalTasks}
          </Text>
        </View>
      </View>

      {/* Progress Bar */}
      <View style={{ height: 7, backgroundColor: colors.surfaceInteractive, borderRadius: 999, overflow: 'hidden' }}>
        <View style={{ height: '100%', width: `${pct}%`, backgroundColor: pct >= 100 ? colors.success : colors.primary }} />
      </View>

      {/* Boost Status Notice */}
      {growthPlan.isNew && !growthPlan.boostEligible && growthPlan.boostRemovalReason && (
        <View style={{ backgroundColor: colors.warningSoft, borderRadius: Radii.sm, padding: 8, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Ionicons name="warning-outline" size={16} color={colors.warning} />
          <Text style={{ flex: 1, fontSize: 11.5, color: colors.textPrimary, fontWeight: '600' }}>
            {growthPlan.boostRemovalReason === 'LOW_RATING'
              ? isSw
                ? 'Upendeleo wa utafutaji umesitishwa kwa sababu tathmini iko chini ya 3.8. Boresha huduma kuurejesha.'
                : 'Discovery boost paused because rating dropped below 3.8 after 5 reviews.'
              : isSw
              ? 'Upendeleo wa utafutaji umesitishwa leo kwa sababu ya oda 2+ zilizokosekana.'
              : 'Discovery boost paused today due to 2+ missed orders.'}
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
                      fontSize: 13,
                      fontWeight: '700',
                      color: colors.textPrimary,
                      textDecorationLine: task.completed ? 'line-through' : 'none',
                    }}
                  >
                    {isSw ? task.titleSw : task.titleEn}
                  </Text>
                  <Text style={{ fontSize: 11, fontWeight: '800', color: task.completed ? colors.success : colors.textSecondary }}>
                    {task.unit === '%'
                      ? `${task.current}%/${task.target}%`
                      : task.unit === 'missed'
                      ? `${task.current}`
                      : `${task.current}/${task.target}`}
                  </Text>
                </View>
                <Text style={{ fontSize: 11.5, color: colors.textSecondary, lineHeight: 16 }}>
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
                      backgroundColor: '#25D366',
                      paddingHorizontal: 12,
                      paddingVertical: 7,
                      borderRadius: Radii.sm,
                    }}
                    onPress={() => void handleShareWhatsApp()}
                    disabled={sharing}
                  >
                    {sharing ? (
                      <ActivityIndicator size="small" color="#FFFFFF" />
                    ) : (
                      <>
                        <Ionicons name="logo-whatsapp" size={15} color="#FFFFFF" />
                        <Text style={{ fontSize: 12, fontWeight: '800', color: '#FFFFFF' }}>
                          {isSw ? 'Sambaza kwenye WhatsApp' : 'Share on WhatsApp'}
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
    </View>
  );
};
