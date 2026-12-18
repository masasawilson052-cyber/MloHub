import { Typography } from '../../../theme/typography';
import React, { useState } from 'react';
import { View, Text, TouchableOpacity, Image, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Radii } from '../../../constants/theme';
import { ThemeColors } from '../../../theme/palettes';
import { RestaurantEntity } from '../../../types/entities';
import { MenuItem, RestaurantLaunchReadiness } from '../../../types/domain';
import { RestaurantHeader } from '../../restaurant-page/RestaurantHeader';
import { translate } from '../../../i18n/translate';
import { formatMoney } from '../../../utils/format';

interface Props {
  restaurant: RestaurantEntity;
  menuItems: MenuItem[];
  readiness: RestaurantLaunchReadiness | null;
  language: 'en' | 'sw';
  colors: ThemeColors;
  onSubmitToGoLive: () => Promise<void>;
  onJumpToStep: (stepKey: 'photos' | 'hours' | 'menu' | 'delivery' | 'payout') => void;
}

export const Step6PreviewAndSubmit: React.FC<Props> = ({
  restaurant,
  menuItems,
  readiness,
  language,
  colors,
  onSubmitToGoLive,
  onJumpToStep,
}) => {
  const isSw = language === 'sw';
  const [submitting, setSubmitting] = useState(false);
  const [errMsg, setErrMsg] = useState('');

  const pct = readiness?.readinessPercent ?? 0;
  const canSubmit = Boolean(readiness?.canSubmitForReview && pct >= 100);
  const dishPrice = (m: MenuItem) => Number(m.priceTzs ?? m.basePrice ?? 0);
  const previewDishes = menuItems.filter((m) => m.isAvailable !== false && dishPrice(m) > 0).slice(0, 6);

  const handleSubmit = async () => {
    setErrMsg('');
    setSubmitting(true);
    try {
      await onSubmitToGoLive();
    } catch (err: any) {
      setErrMsg(err?.message || (translate("restaurant.step6PreviewAndSubmit.failedToSubmitFor", isSw ? 'sw' : 'en')));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <View style={{ gap: 14 }}>
      <Text style={{ fontSize: Typography.body.fontSize, fontWeight: '800', color: colors.textPrimary }}>
        {translate("restaurant.step6PreviewAndSubmit.6CustomerPreviewSubmit", isSw ? 'sw' : 'en')}
      </Text>
      <Text style={{ fontSize: Typography.bodySmall.fontSize, color: colors.textSecondary }}>
        {canSubmit
          ? translate("restaurant.step6PreviewAndSubmit.thisIsExactlyHow", isSw ? 'sw' : 'en')
          : translate("restaurant.step6PreviewAndSubmit.readinessIsFinishThe", isSw ? 'sw' : 'en', { v0: pct })}
      </Text>

      {!canSubmit && readiness?.blockers && readiness.blockers.length > 0 && (
        <View style={{ backgroundColor: colors.warningSoft, borderRadius: Radii.md, padding: 12, gap: 6, borderWidth: 1, borderColor: colors.warning }}>
          <Text style={{ fontSize: Typography.bodySmall.fontSize, fontWeight: '800', color: colors.warning }}>
            {translate("restaurant.step6PreviewAndSubmit.remainingItemsToReach", isSw ? 'sw' : 'en')}
          </Text>
          {readiness.blockers.map((b, i) => (
            <Text key={i} style={{ fontSize: Typography.caption.fontSize, color: colors.textPrimary }}>
              • {b}
            </Text>
          ))}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 }}>
            {!readiness.criteria?.hasCoverImage || !readiness.criteria?.hasLogo ? (
              <TouchableOpacity onPress={() => onJumpToStep('photos')} style={{ backgroundColor: colors.card, paddingHorizontal: 10, paddingVertical: 5, borderRadius: Radii.full }}>
                <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '700', color: colors.primary }}>{translate("restaurant.step6PreviewAndSubmit.photos", isSw ? 'sw' : 'en')}</Text>
              </TouchableOpacity>
            ) : null}
            {!readiness.criteria?.hasOperatingHours ? (
              <TouchableOpacity onPress={() => onJumpToStep('hours')} style={{ backgroundColor: colors.card, paddingHorizontal: 10, paddingVertical: 5, borderRadius: Radii.full }}>
                <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '700', color: colors.primary }}>{translate("restaurant.step6PreviewAndSubmit.hours", isSw ? 'sw' : 'en')}</Text>
              </TouchableOpacity>
            ) : null}
            {!readiness.criteria?.hasValidMenuItem ? (
              <TouchableOpacity onPress={() => onJumpToStep('menu')} style={{ backgroundColor: colors.card, paddingHorizontal: 10, paddingVertical: 5, borderRadius: Radii.full }}>
                <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '700', color: colors.primary }}>{translate("restaurant.step6PreviewAndSubmit.menu", isSw ? 'sw' : 'en')}</Text>
              </TouchableOpacity>
            ) : null}
            {!readiness.deliveryConfigured ? (
              <TouchableOpacity onPress={() => onJumpToStep('delivery')} style={{ backgroundColor: colors.card, paddingHorizontal: 10, paddingVertical: 5, borderRadius: Radii.full }}>
                <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '700', color: colors.primary }}>{translate("restaurant.step6PreviewAndSubmit.delivery", isSw ? 'sw' : 'en')}</Text>
              </TouchableOpacity>
            ) : null}
            {!readiness.criteria?.hasPayoutConfigured ? (
              <TouchableOpacity onPress={() => onJumpToStep('payout')} style={{ backgroundColor: colors.card, paddingHorizontal: 10, paddingVertical: 5, borderRadius: Radii.full }}>
                <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '700', color: colors.primary }}>{translate("restaurant.step6PreviewAndSubmit.payout", isSw ? 'sw' : 'en')}</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        </View>
      )}

      {/* Customer-Facing Store Preview Frame */}
      <View style={{ borderWidth: 1.5, borderColor: colors.border, borderRadius: Radii.lg, overflow: 'hidden', backgroundColor: colors.appBackground }}>
        <View style={{ backgroundColor: colors.surface, paddingHorizontal: 12, paddingVertical: 6, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Ionicons name="eye-outline" size={14} color={colors.textSecondary} />
          <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '700', color: colors.textSecondary }}>
            {translate("restaurant.step6PreviewAndSubmit.customerStorefrontPreview", isSw ? 'sw' : 'en')}
          </Text>
        </View>

        <RestaurantHeader
          restaurant={restaurant as any}
          supportsReservations={false}
          onOpenReserveModal={() => undefined}
        />

        <View style={{ padding: 12, gap: 8 }}>
          <Text style={{ fontSize: Typography.bodySmall.fontSize, fontWeight: '800', color: colors.textPrimary }}>
            {translate("restaurant.step6PreviewAndSubmit.menuDishes", isSw ? 'sw' : 'en', { v0: menuItems.length })}
          </Text>
          {previewDishes.map((dish) => (
            <View
              key={dish.id}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: colors.card, padding: 10, borderRadius: Radii.sm, borderWidth: 1, borderColor: colors.border }}
            >
              {dish.imageUrl ? (
                <Image source={{ uri: dish.imageUrl }} style={{ width: 52, height: 52, borderRadius: 8 }} />
              ) : (
                <View style={{ width: 52, height: 52, borderRadius: 8, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' }}>
                  <Ionicons name="restaurant-outline" size={20} color={colors.textMuted} />
                </View>
              )}
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: Typography.bodySmall.fontSize, fontWeight: '700', color: colors.textPrimary }}>
                  {isSw ? dish.nameSw || dish.name : dish.name}
                </Text>
                <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '800', color: colors.primary }}>{formatMoney(dishPrice(dish))}
                </Text>
              </View>
            </View>
          ))}
        </View>
      </View>

      {!!errMsg && <Text style={{ fontSize: Typography.caption.fontSize, color: colors.danger, fontWeight: '700' }}>{errMsg}</Text>}

      <TouchableOpacity
        style={{
          backgroundColor: canSubmit ? colors.success : colors.surfaceInteractive,
          borderRadius: Radii.md,
          paddingVertical: 14,
          alignItems: 'center',
          flexDirection: 'row',
          justifyContent: 'center',
          gap: 8,
        }}
        disabled={!canSubmit || submitting}
        onPress={() => void handleSubmit()}
      >
        {submitting ? (
          <ActivityIndicator color={colors.onPrimary} />
        ) : (
          <>
            <Ionicons name="rocket-outline" size={18} color={canSubmit ? colors.onPrimary : colors.textMuted} />
            <Text style={{ fontSize: Typography.body.fontSize, fontWeight: '800', color: canSubmit ? colors.onPrimary : colors.textMuted }}>
              {translate("restaurant.step6PreviewAndSubmit.submitToGoLive", isSw ? 'sw' : 'en')}
            </Text>
          </>
        )}
      </TouchableOpacity>
    </View>
  );
};
