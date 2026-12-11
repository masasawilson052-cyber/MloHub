import React, { useState } from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Radii } from '../../../constants/theme';
import { ThemeColors } from '../../../theme/palettes';
import { RestaurantGrowthPlan } from '../../../types/domain';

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
            <Text style={{ fontSize: 14.5, fontWeight: '800', color: colors.success }}>
              {isSw ? 'Asante! Umekamilisha oda yako ya kwanza!' : 'Thank you! First order completed!'}
            </Text>
          </View>
          <TouchableOpacity onPress={() => setDismissedCongrats(true)} style={{ padding: 4 }}>
            <Ionicons name="close" size={18} color={colors.textSecondary} />
          </TouchableOpacity>
        </View>
        <Text style={{ fontSize: 12.5, color: colors.textPrimary, lineHeight: 18 }}>
          {isSw
            ? `Hongera sana kwa huduma bora kwenye oda ${firstOrder.orderNumber}. Endelea na kasi hii kupata wateja wa kudumu na tathmini nzuri!`
            : `Great work completing ${firstOrder.orderNumber}! Keeping this speed and quality turns first-time buyers into loyal regulars.`}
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
      label: isSw ? '1. Kubali oda ndani ya dakika 3' : '1. Accept within 3 minutes',
    },
    {
      done: cookingDone,
      label: isSw ? '2. Pika kwa makini na muda sahihi' : '2. Cook carefully on schedule',
    },
    {
      done: readyDone,
      label: isSw ? '3. Weka "Tayari" kwa wakati' : '3. Mark "Ready" on time',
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
          <Text style={{ fontSize: 14.5, fontWeight: '800', color: colors.primary }}>
            {isSw ? 'Oda yako ya kwanza imefika!' : 'Your first order has arrived!'}
          </Text>
          <Text style={{ fontSize: 12, color: colors.textSecondary }}>
            {firstOrder.orderNumber}
          </Text>
        </View>
        <TouchableOpacity
          style={{ backgroundColor: colors.primary, paddingHorizontal: 12, paddingVertical: 7, borderRadius: Radii.sm }}
          onPress={onOpenKitchen}
        >
          <Text style={{ fontSize: 12, fontWeight: '800', color: colors.onPrimary }}>
            {isSw ? 'Fungua Jikoni →' : 'Open Kitchen →'}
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
                fontSize: 12.5,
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
