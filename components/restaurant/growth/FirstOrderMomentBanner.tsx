import { Typography } from '../../../theme/typography';
import React, { useState } from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Radii } from '../../../constants/theme';
import { ThemeColors } from '../../../theme/palettes';
import { RestaurantGrowthPlan } from '../../../types/domain';
import { translate } from '../../../i18n/translate';

interface Props {
  growthPlan: RestaurantGrowthPlan | null;
  language: 'en' | 'sw';
  colors: ThemeColors;
  onOpenKitchen: () => void;
}

export const FirstOrderMomentBanner: React.FC<Props> = ({
  growthPlan,
  language,
  colors,
  onOpenKitchen,
}) => {
  const [dismissedCongrats, setDismissedCongrats] = useState(false);
  const isSw = language === 'sw';

  const firstOrder = growthPlan?.firstPaidOrder;
  if (!growthPlan || !firstOrder || growthPlan.paidOrdersCount > 1) return null;

  const status = String(firstOrder.status || '').toUpperCase();
  const isCompleted = status === 'COMPLETED' || status === 'DELIVERED';
  const isCancelled = status === 'CANCELLED' || status === 'REJECTED';
  if (isCancelled) return null;

  if (isCompleted) {
    if (dismissedCongrats) return null;
    return (
      <View
        style={{
          backgroundColor: colors.successSoft,
          borderRadius: Radii.lg,
          borderWidth: 1.5,
          borderColor: colors.success,
          padding: 14,
          marginHorizontal: 16,
          marginTop: 12,
          gap: 6,
        }}
      >
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
            <Ionicons name="trophy" size={18} color={colors.success} />
            <Text style={{ fontSize: Typography.body.fontSize, fontWeight: '800', color: colors.success }}>
              {translate("restaurant.firstOrderMomentBanner.thankYouFirstOrder", isSw ? 'sw' : 'en')}
            </Text>
          </View>
          <TouchableOpacity accessibilityLabel="Action" onPress={() => setDismissedCongrats(true)} style={{ padding: 4 }}>
            <Ionicons name="close" size={18} color={colors.textSecondary} />
          </TouchableOpacity>
        </View>
        <Text style={{ fontSize: Typography.bodySmall.fontSize, color: colors.textPrimary, lineHeight: 18 }}>
          {translate("restaurant.firstOrderMomentBanner.greatWorkCompletingKeeping", isSw ? 'sw' : 'en', { v0: firstOrder.orderNumber })}
        </Text>
      </View>
    );
  }

  const acceptedDone = Boolean(firstOrder.acceptedAt) || ['ACCEPTED', 'PREPARING', 'READY'].includes(status);
  const cookingDone = ['PREPARING', 'READY'].includes(status);
  const readyDone = Boolean(firstOrder.readyAt) || status === 'READY';

  const steps = [
    {
      done: acceptedDone,
      label: translate("restaurant.firstOrderMomentBanner.1AcceptWithin3", isSw ? 'sw' : 'en'),
    },
    {
      done: cookingDone,
      label: translate("restaurant.firstOrderMomentBanner.2CookCarefullyOn", isSw ? 'sw' : 'en'),
    },
    {
      done: readyDone,
      label: translate("restaurant.firstOrderMomentBanner.3MarkReadyOn", isSw ? 'sw' : 'en'),
    },
  ];

  return (
    <View
      style={{
        backgroundColor: colors.primarySoft,
        borderRadius: Radii.lg,
        borderWidth: 1.5,
        borderColor: colors.primary,
        padding: 14,
        marginHorizontal: 16,
        marginTop: 12,
        gap: 8,
      }}
    >
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: Typography.body.fontSize, fontWeight: '800', color: colors.primary }}>
            {translate("restaurant.firstOrderMomentBanner.yourFirstOrderHas", isSw ? 'sw' : 'en')}
          </Text>
          <Text style={{ fontSize: Typography.caption.fontSize, color: colors.textSecondary }}>
            {firstOrder.orderNumber}
          </Text>
        </View>
        <TouchableOpacity
          style={{ backgroundColor: colors.primary, paddingHorizontal: 12, paddingVertical: 7, borderRadius: Radii.sm }}
          onPress={onOpenKitchen}
        >
          <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '800', color: colors.onPrimary }}>
            {translate("restaurant.firstOrderMomentBanner.openKitchen", isSw ? 'sw' : 'en')}
          </Text>
        </TouchableOpacity>
      </View>

      <View style={{ gap: 5 }}>
        {steps.map((s) => (
          <View key={s.label} style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
            <Ionicons
              name={s.done ? 'checkmark-circle' : 'ellipse-outline'}
              size={17}
              color={s.done ? colors.success : colors.primary}
            />
            <Text
              style={{
                fontSize: Typography.bodySmall.fontSize,
                fontWeight: '700',
                color: colors.textPrimary,
                textDecorationLine: s.done ? 'line-through' : 'none',
              }}
            >
              {s.label}
            </Text>
          </View>
        ))}
      </View>
    </View>
  );
};
