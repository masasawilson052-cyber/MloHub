import React from 'react';
import { View, Text, Image, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Radii } from '../../../constants/theme';
import { ThemeColors } from '../../../theme/palettes';
import { RestaurantEntity } from '../../../db/types';
import { RestaurantLaunchReadiness } from '../../../types/domain';
import { RestaurantPayoutVerificationPanel } from '../RestaurantPayoutVerificationPanel';

interface Props {
  restaurant: RestaurantEntity;
  readiness: RestaurantLaunchReadiness | null;
  loading: boolean;
  language: 'en' | 'sw';
  colors: ThemeColors;
  onRefreshReadiness: () => void;
}

const CheckRow: React.FC<{ label: string; met?: boolean; colors: ThemeColors }> = ({
  label,
  met,
  colors,
}) => (
  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 2 }}>
    <Text style={{ fontSize: 12.5, color: colors.textPrimary }}>{label}</Text>
    <Ionicons
      name={met ? 'checkmark-circle' : 'close-circle'}
      size={16}
      color={met ? colors.success : colors.danger}
    />
  </View>
);

export const LaunchReviewCards: React.FC<Props> = ({
  restaurant,
  readiness,
  loading,
  language,
  colors,
  onRefreshReadiness,
}) => {
  const isSw = language === 'sw';
  const pct = Math.max(0, Math.min(100, readiness?.readinessPercent ?? 0));
  const statusLabel = restaurant.launchStatus || (restaurant as any).launch_status || 'SETUP_REQUIRED';

  const cardStyle = {
    backgroundColor: colors.card,
    borderRadius: Radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 12,
    gap: 8,
  } as const;

  const labelStyle = {
    fontSize: 11,
    fontWeight: '800' as const,
    color: colors.textSecondary,
    textTransform: 'uppercase' as const,
    letterSpacing: 0.4,
  };

  return (
    <View style={{ gap: 10 }}>
      {/* Readiness Header */}
      <View
        style={{
          backgroundColor: pct >= 100 ? colors.successSoft : colors.warningSoft,
          borderRadius: Radii.md,
          borderWidth: 1,
          borderColor: pct >= 100 ? colors.success : colors.warning,
          padding: 12,
          gap: 6,
        }}
      >
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Ionicons name="rocket-outline" size={17} color={pct >= 100 ? colors.success : colors.warning} />
            <Text style={{ fontSize: 13, fontWeight: '800', color: colors.textPrimary }}>
              {isSw ? 'Ukaguzi wa Kuzindua (Gate B)' : 'Gate B Launch Review'}
            </Text>
          </View>
          {loading ? (
            <ActivityIndicator size="small" color={colors.primary} />
          ) : (
            <View style={{ backgroundColor: colors.card, paddingHorizontal: 8, paddingVertical: 3, borderRadius: Radii.full }}>
              <Text style={{ fontSize: 11, fontWeight: '800', color: pct >= 100 ? colors.success : colors.warning }}>
                {pct}% • {statusLabel}
              </Text>
            </View>
          )}
        </View>
        <View style={{ height: 6, backgroundColor: colors.card, borderRadius: 999, overflow: 'hidden' }}>
          <View
            style={{
              height: '100%',
              width: `${pct}%`,
              backgroundColor: pct >= 100 ? colors.success : colors.warning,
            }}
          />
        </View>
      </View>

      {/* Card 1: Branding & Photos */}
      <View style={cardStyle}>
        <Text style={labelStyle}>{isSw ? '1. Picha na Muonekano' : '1. Branding & Photos'}</Text>
        <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
          {restaurant.coverImageUrl ? (
            <Image
              source={{ uri: restaurant.coverImageUrl }}
              style={{ flex: 1, height: 84, borderRadius: Radii.sm }}
              resizeMode="cover"
            />
          ) : (
            <View
              style={{
                flex: 1,
                height: 84,
                borderRadius: Radii.sm,
                backgroundColor: colors.surface,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Text style={{ fontSize: 11, color: colors.textMuted }}>
                {isSw ? 'Hakuna picha ya jalada' : 'No cover photo'}
              </Text>
            </View>
          )}
          {restaurant.logoUrl ? (
            <Image source={{ uri: restaurant.logoUrl }} style={{ width: 56, height: 56, borderRadius: 28 }} />
          ) : (
            <View
              style={{
                width: 56,
                height: 56,
                borderRadius: 28,
                backgroundColor: colors.surface,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Ionicons name="image-outline" size={20} color={colors.textMuted} />
            </View>
          )}
        </View>
        <CheckRow label={isSw ? 'Picha ya jalada (Cover)' : 'Cover photo'} met={readiness?.criteria?.hasCoverImage} colors={colors} />
        <CheckRow label={isSw ? 'Nembo (Logo)' : 'Logo'} met={readiness?.criteria?.hasLogo} colors={colors} />
        {readiness && (
          <View
            style={{
              backgroundColor: colors.surface,
              borderRadius: Radii.sm,
              padding: 8,
              flexDirection: 'row',
              justifyContent: 'space-between',
              alignItems: 'center',
            }}
          >
            <Text style={{ fontSize: 11.5, color: colors.textSecondary }}>
              {isSw ? 'Picha za vyakula (lengo laini 60%)' : 'Dish photos (60% soft goal)'}
            </Text>
            <Text
              style={{
                fontSize: 12,
                fontWeight: '800',
                color: readiness.menuPhotoSoftGoalMet ? colors.success : colors.primary,
              }}
            >
              {readiness.menuPhotoPercent ?? 0}%
            </Text>
          </View>
        )}
      </View>

      {/* Card 2: Branch, Location, Hours & Delivery */}
      <View style={cardStyle}>
        <Text style={labelStyle}>
          {isSw ? '2. Tawi, Masaa na Uwasilishaji' : '2. Branch, Hours & Delivery'}
        </Text>
        <Text style={{ fontSize: 12.5, color: colors.textSecondary }}>
          {restaurant.address || restaurant.neighborhood || '—'}
        </Text>
        <CheckRow label={isSw ? 'Tawi hai' : 'Active branch'} met={readiness?.criteria?.hasActiveBranch} colors={colors} />
        <CheckRow label={isSw ? 'Alama sahihi ya ramani (GPS)' : 'Exact GPS pin'} met={readiness?.criteria?.hasAddress} colors={colors} />
        <CheckRow label={isSw ? 'Masaa ya kufungua' : 'Opening hours'} met={readiness?.criteria?.hasOperatingHours} colors={colors} />
        <CheckRow label={isSw ? 'Mipangilio ya uwasilishaji' : 'Delivery settings'} met={readiness?.deliveryConfigured} colors={colors} />
      </View>

      {/* Card 3: Menu & Compliance */}
      <View style={cardStyle}>
        <Text style={labelStyle}>{isSw ? '3. Menyu na Nyaraka' : '3. Menu & Compliance'}</Text>
        <CheckRow
          label={
            isSw
              ? `Menyu hai yenye bei (${readiness?.menuItemCount ?? 0} vyakula)`
              : `Active priced menu (${readiness?.menuItemCount ?? 0} dishes)`
          }
          met={Boolean(readiness?.criteria?.hasValidMenuItem && readiness?.criteria?.hasPricedItem)}
          colors={colors}
        />
        <CheckRow label={isSw ? 'Nyaraka 3 zimehakikiwa' : '3 verified business documents'} met={readiness?.criteria?.hasVerificationDoc} colors={colors} />
        <CheckRow label={isSw ? 'Simu ya mmiliki imethibitishwa' : 'Verified owner phone'} met={readiness?.criteria?.hasPhone} colors={colors} />
      </View>

      {/* Card 4: Payout Name Verification */}
      <View style={cardStyle}>
        <Text style={labelStyle}>
          {isSw ? '4. Uhakiki wa Akaunti ya Malipo' : '4. Payout Account Name Check'}
        </Text>
        <View style={{ backgroundColor: colors.warningSoft, borderRadius: Radii.sm, padding: 8 }}>
          <Text style={{ fontSize: 11.5, color: colors.textPrimary, fontWeight: '600' }}>
            {isSw
              ? `Hakikisha jina lililosajiliwa linafanana na mmiliki (${restaurant.ownerName || '—'}) au biashara (${restaurant.name}). Usiidhinishe namba ya mtu mwingine.`
              : `Verify the registered payout name matches owner (${restaurant.ownerName || '—'}) or business (${restaurant.name}). Never approve payouts to an unmatched name.`}
          </Text>
        </View>
        <CheckRow
          label={isSw ? 'Akaunti ya malipo imewekwa' : 'Payout account submitted'}
          met={readiness?.hasPayoutDestination ?? readiness?.criteria?.hasPayoutConfigured}
          colors={colors}
        />
        <CheckRow
          label={isSw ? 'Akaunti ya malipo imehakikiwa na msimamizi' : 'Payout account verified by admin'}
          met={readiness?.hasVerifiedPayoutDestination}
          colors={colors}
        />
        <RestaurantPayoutVerificationPanel
          restaurantId={restaurant.id}
          onStatusChanged={onRefreshReadiness}
        />
      </View>

      {readiness?.blockers && readiness.blockers.length > 0 && (
        <View style={{ backgroundColor: colors.dangerSoft, borderRadius: Radii.md, padding: 10, gap: 3 }}>
          <Text style={{ fontSize: 11.5, fontWeight: '800', color: colors.danger }}>
            {isSw ? 'Vizuizi vya Kuzindua:' : 'Launch Blockers:'}
          </Text>
          {readiness.blockers.map((b, i) => (
            <Text key={i} style={{ fontSize: 11.5, color: colors.danger }}>
              • {b}
            </Text>
          ))}
        </View>
      )}
    </View>
  );
};
