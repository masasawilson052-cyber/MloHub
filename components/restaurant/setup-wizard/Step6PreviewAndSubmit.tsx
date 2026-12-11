import React, { useState } from 'react';
import { View, Text, TouchableOpacity, Image, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Radii } from '../../../constants/theme';
import { ThemeColors } from '../../../theme/palettes';
import { RestaurantEntity } from '../../../db/types';
import { MenuItem, RestaurantLaunchReadiness } from '../../../types/domain';
import { RestaurantHeader } from '../../restaurant-page/RestaurantHeader';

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
      setErrMsg(err?.message || (isSw ? 'Imeshindwa kuwasilisha ombi la kuzindua.' : 'Failed to submit for launch review.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <View style={{ gap: 14 }}>
      <Text style={{ fontSize: 16, fontWeight: '800', color: colors.textPrimary }}>
        {isSw ? '6. Muonekano wa mteja na kuwasilisha' : '6. Customer preview & submit to go live'}
      </Text>
      <Text style={{ fontSize: 13, color: colors.textSecondary }}>
        {canSubmit
          ? isSw
            ? 'Hivi ndivyo wateja watakavyoona mgahawa wako kwenye MloHub. Bonyeza "Wasilisha ili uanze kuuza" sasa!'
            : 'This is exactly how customers will see your restaurant on MloHub. Tap "Submit to go live" when ready!'
          : isSw
          ? `Bado haujafika 100% (sasa ${pct}%). Kamilisha vipengele vilivyobaki hapa chini.`
          : `Readiness is ${pct}%. Finish the remaining items below to unlock Submit to go live.`}
      </Text>

      {!canSubmit && readiness?.blockers && readiness.blockers.length > 0 && (
        <View style={{ backgroundColor: colors.warningSoft, borderRadius: Radii.md, padding: 12, gap: 6, borderWidth: 1, borderColor: colors.warning }}>
          <Text style={{ fontSize: 12.5, fontWeight: '800', color: colors.warning }}>
            {isSw ? 'Vilivyobaki kufika 100%:' : 'Remaining items to reach 100%:'}
          </Text>
          {readiness.blockers.map((b, i) => (
            <Text key={i} style={{ fontSize: 12, color: colors.textPrimary }}>
              • {b}
            </Text>
          ))}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 }}>
            {!readiness.criteria?.hasCoverImage || !readiness.criteria?.hasLogo ? (
              <TouchableOpacity onPress={() => onJumpToStep('photos')} style={{ backgroundColor: colors.card, paddingHorizontal: 10, paddingVertical: 5, borderRadius: Radii.full }}>
                <Text style={{ fontSize: 11.5, fontWeight: '700', color: colors.primary }}>{isSw ? 'Picha →' : 'Photos →'}</Text>
              </TouchableOpacity>
            ) : null}
            {!readiness.criteria?.hasOperatingHours ? (
              <TouchableOpacity onPress={() => onJumpToStep('hours')} style={{ backgroundColor: colors.card, paddingHorizontal: 10, paddingVertical: 5, borderRadius: Radii.full }}>
                <Text style={{ fontSize: 11.5, fontWeight: '700', color: colors.primary }}>{isSw ? 'Masaa →' : 'Hours →'}</Text>
              </TouchableOpacity>
            ) : null}
            {!readiness.criteria?.hasValidMenuItem ? (
              <TouchableOpacity onPress={() => onJumpToStep('menu')} style={{ backgroundColor: colors.card, paddingHorizontal: 10, paddingVertical: 5, borderRadius: Radii.full }}>
                <Text style={{ fontSize: 11.5, fontWeight: '700', color: colors.primary }}>{isSw ? 'Menyu →' : 'Menu →'}</Text>
              </TouchableOpacity>
            ) : null}
            {!readiness.deliveryConfigured ? (
              <TouchableOpacity onPress={() => onJumpToStep('delivery')} style={{ backgroundColor: colors.card, paddingHorizontal: 10, paddingVertical: 5, borderRadius: Radii.full }}>
                <Text style={{ fontSize: 11.5, fontWeight: '700', color: colors.primary }}>{isSw ? 'Delivery →' : 'Delivery →'}</Text>
              </TouchableOpacity>
            ) : null}
            {!readiness.criteria?.hasPayoutConfigured ? (
              <TouchableOpacity onPress={() => onJumpToStep('payout')} style={{ backgroundColor: colors.card, paddingHorizontal: 10, paddingVertical: 5, borderRadius: Radii.full }}>
                <Text style={{ fontSize: 11.5, fontWeight: '700', color: colors.primary }}>{isSw ? 'Malipo →' : 'Payout →'}</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        </View>
      )}

      {/* Customer-Facing Store Preview Frame */}
      <View style={{ borderWidth: 1.5, borderColor: colors.border, borderRadius: Radii.lg, overflow: 'hidden', backgroundColor: colors.appBackground }}>
        <View style={{ backgroundColor: colors.surface, paddingHorizontal: 12, paddingVertical: 6, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Ionicons name="eye-outline" size={14} color={colors.textSecondary} />
          <Text style={{ fontSize: 11.5, fontWeight: '700', color: colors.textSecondary }}>
            {isSw ? 'Muonekano wa mteja (Live Preview)' : 'Customer Storefront Preview'}
          </Text>
        </View>

        <RestaurantHeader
          restaurant={restaurant as any}
          supportsReservations={false}
          onOpenReserveModal={() => undefined}
        />

        <View style={{ padding: 12, gap: 8 }}>
          <Text style={{ fontSize: 13.5, fontWeight: '800', color: colors.textPrimary }}>
            {isSw ? `Menyu (${menuItems.length} vyakula)` : `Menu (${menuItems.length} dishes)`}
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
                <Text style={{ fontSize: 13, fontWeight: '700', color: colors.textPrimary }}>
                  {isSw ? dish.nameSw || dish.name : dish.name}
                </Text>
                <Text style={{ fontSize: 12, fontWeight: '800', color: colors.primary }}>
                  TZS {dishPrice(dish).toLocaleString()}
                </Text>
              </View>
            </View>
          ))}
        </View>
      </View>

      {!!errMsg && <Text style={{ fontSize: 12, color: colors.danger, fontWeight: '700' }}>{errMsg}</Text>}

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
            <Text style={{ fontSize: 15, fontWeight: '800', color: canSubmit ? colors.onPrimary : colors.textMuted }}>
              {isSw ? 'Wasilisha ili uanze kuuza' : 'Submit to go live'}
            </Text>
          </>
        )}
      </TouchableOpacity>
    </View>
  );
};
