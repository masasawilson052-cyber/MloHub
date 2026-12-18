import { Typography } from '../../../theme/typography';
import React from 'react';
import { View, Text, Image, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Radii } from '../../../constants/theme';
import { ThemeColors } from '../../../theme/palettes';
import { RestaurantEntity } from '../../../types/entities';
import { RestaurantLaunchReadiness } from '../../../types/domain';
import { RestaurantPayoutVerificationPanel } from '../RestaurantPayoutVerificationPanel';
import { translate } from '../../../i18n/translate';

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
    <Text style={{ fontSize: Typography.bodySmall.fontSize, color: colors.textPrimary }}>{label}</Text>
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
    fontSize: Typography.caption.fontSize,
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
            <Text style={{ fontSize: Typography.bodySmall.fontSize, fontWeight: '800', color: colors.textPrimary }}>
              {translate("admin.launchReviewCards.gateBLaunchReview", isSw ? 'sw' : 'en')}
            </Text>
          </View>
          {loading ? (
            <ActivityIndicator size="small" color={colors.primary} />
          ) : (
            <View style={{ backgroundColor: colors.card, paddingHorizontal: 8, paddingVertical: 3, borderRadius: Radii.full }}>
              <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '800', color: pct >= 100 ? colors.success : colors.warning }}>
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
        <Text style={labelStyle}>{translate("admin.launchReviewCards.1BrandingPhotos", isSw ? 'sw' : 'en')}</Text>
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
              <Text style={{ fontSize: Typography.caption.fontSize, color: colors.textMuted }}>
                {translate("admin.launchReviewCards.noCoverPhoto", isSw ? 'sw' : 'en')}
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
        <CheckRow label={translate("admin.launchReviewCards.coverPhoto", isSw ? 'sw' : 'en')} met={readiness?.criteria?.hasCoverImage} colors={colors} />
        <CheckRow label={translate("admin.launchReviewCards.logo", isSw ? 'sw' : 'en')} met={readiness?.criteria?.hasLogo} colors={colors} />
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
            <Text style={{ fontSize: Typography.caption.fontSize, color: colors.textSecondary }}>
              {translate("admin.launchReviewCards.dishPhotos60Soft", isSw ? 'sw' : 'en')}
            </Text>
            <Text
              style={{
                fontSize: Typography.caption.fontSize,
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
          {translate("admin.launchReviewCards.2BranchHoursDelivery", isSw ? 'sw' : 'en')}
        </Text>
        <Text style={{ fontSize: Typography.bodySmall.fontSize, color: colors.textSecondary }}>
          {restaurant.address || restaurant.neighborhood || '—'}
        </Text>
        <CheckRow label={translate("admin.launchReviewCards.activeBranch", isSw ? 'sw' : 'en')} met={readiness?.criteria?.hasActiveBranch} colors={colors} />
        <CheckRow label={translate("admin.launchReviewCards.exactGpsPin", isSw ? 'sw' : 'en')} met={readiness?.criteria?.hasAddress} colors={colors} />
        <CheckRow label={translate("admin.launchReviewCards.openingHours", isSw ? 'sw' : 'en')} met={readiness?.criteria?.hasOperatingHours} colors={colors} />
        <CheckRow label={translate("admin.launchReviewCards.deliverySettings", isSw ? 'sw' : 'en')} met={readiness?.deliveryConfigured} colors={colors} />
      </View>

      {/* Card 3: Menu & Compliance */}
      <View style={cardStyle}>
        <Text style={labelStyle}>{translate("admin.launchReviewCards.3MenuCompliance", isSw ? 'sw' : 'en')}</Text>
        <CheckRow
          label={
            translate("admin.launchReviewCards.activePricedMenuDishes", isSw ? 'sw' : 'en', { v0: readiness?.menuItemCount ?? 0 })
          }
          met={Boolean(readiness?.criteria?.hasValidMenuItem && readiness?.criteria?.hasPricedItem)}
          colors={colors}
        />
        <CheckRow label={translate("admin.launchReviewCards.3VerifiedBusinessDocuments", isSw ? 'sw' : 'en')} met={readiness?.criteria?.hasVerificationDoc} colors={colors} />
        <CheckRow label={translate("admin.launchReviewCards.verifiedOwnerPhone", isSw ? 'sw' : 'en')} met={readiness?.criteria?.hasPhone} colors={colors} />
      </View>

      {/* Card 4: Payout Name Verification */}
      <View style={cardStyle}>
        <Text style={labelStyle}>
          {translate("admin.launchReviewCards.4PayoutAccountName", isSw ? 'sw' : 'en')}
        </Text>
        <View style={{ backgroundColor: colors.warningSoft, borderRadius: Radii.sm, padding: 8 }}>
          <Text style={{ fontSize: Typography.caption.fontSize, color: colors.textPrimary, fontWeight: '600' }}>
            {translate("admin.launchReviewCards.verifyTheRegisteredPayout", isSw ? 'sw' : 'en', { v0: restaurant.ownerName || '—', v1: restaurant.name })}
          </Text>
        </View>
        <CheckRow
          label={translate("admin.launchReviewCards.payoutAccountSubmitted", isSw ? 'sw' : 'en')}
          met={readiness?.hasPayoutDestination ?? readiness?.criteria?.hasPayoutConfigured}
          colors={colors}
        />
        <CheckRow
          label={translate("admin.launchReviewCards.payoutAccountVerifiedBy", isSw ? 'sw' : 'en')}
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
          <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '800', color: colors.danger }}>
            {translate("admin.launchReviewCards.launchBlockers", isSw ? 'sw' : 'en')}
          </Text>
          {readiness.blockers.map((b, i) => (
            <Text key={i} style={{ fontSize: Typography.caption.fontSize, color: colors.danger }}>
              • {b}
            </Text>
          ))}
        </View>
      )}
    </View>
  );
};
