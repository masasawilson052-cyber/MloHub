import React, { useMemo, useState } from 'react';
import { Image, Linking, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { getMapTilerStaticImageUrl } from '../../config/maps';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { ThemeColors } from '../../theme/palettes';
import { BrandTokens, DarkTokens } from '../../theme/tokens';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Typography } from '../../theme/typography';
import { BranchDeliveryZone, CustomerSavedAddress } from '../../types/domain';
import { formatMoney } from '../../utils/format';
import { directionsUrl } from '../../utils/directions';
import { DAR_ES_SALAAM_DEFAULT_COORDS } from '../../lib/pinPickerLogic';
import { PinPickerMap } from '../maps/PinPickerMap';
import { Button, Icon } from '../ui';
import { DropoffChoice, DropoffPreference } from './DropoffChoice';

export interface WhereSectionProps {
  layoutMode: 'A' | 'B';
  expanded: boolean;
  onToggleExpand: () => void;
  onDone?: () => void;
  isPickup: boolean;
  restaurantName: string;
  branchAddress?: string | null;
  branchLat?: number | null;
  branchLng?: number | null;
  savedAddresses: CustomerSavedAddress[];
  selectedAddressId: string | null;
  onSelectSavedAddress: (_addr: CustomerSavedAddress) => void;
  deliveryAddress: string;
  onChangeDeliveryAddress: (_txt: string) => void;
  landmark: string;
  onChangeLandmark: (_txt: string) => void;
  dropoffPreference: DropoffPreference;
  onChangeDropoffPreference: (_val: DropoffPreference) => void;
  destinationCoords: { latitude: number; longitude: number } | null;
  onPinSave: (_coords: { latitude: number; longitude: number; landmark?: string }) => void;
  deliveryPricingMode: 'ROUTE_DISTANCE' | 'FIXED_ZONE';
  deliveryZones: BranchDeliveryZone[];
  selectedDeliveryZone: BranchDeliveryZone | null;
  onSelectDeliveryZone: (_zone: BranchDeliveryZone) => void;
  quoteError: string | null;
  isOutsideDeliveryRange: boolean;
  stepNumber?: number;
}

export const WhereSection: React.FC<WhereSectionProps> = ({
  layoutMode,
  expanded,
  onToggleExpand,
  onDone,
  isPickup,
  restaurantName,
  branchAddress,
  branchLat,
  branchLng,
  savedAddresses,
  selectedAddressId,
  onSelectSavedAddress,
  deliveryAddress,
  onChangeDeliveryAddress,
  landmark,
  onChangeLandmark,
  dropoffPreference,
  onChangeDropoffPreference,
  destinationCoords,
  onPinSave,
  deliveryPricingMode,
  deliveryZones,
  selectedDeliveryZone,
  onSelectDeliveryZone,
  quoteError,
  isOutsideDeliveryRange,
  stepNumber,
}) => {
  const { colors, isDark } = useTheme();
  const { t } = useLanguage();
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  const [showPinPicker, setShowPinPicker] = useState(false);
  const [staticMapErr, setStaticMapErr] = useState(false);
  const staticMapUrl = useMemo(
    () => getMapTilerStaticImageUrl(destinationCoords?.latitude, destinationCoords?.longitude, { width: 120, height: 120, isDark }),
    [destinationCoords?.latitude, destinationCoords?.longitude, isDark]
  );

  const dropoffLabels: Record<DropoffPreference, string> = {
    HAND_TO_ME: t('checkoutDropoffHandToMe'),
    MEET_AT_GATE: t('checkoutDropoffMeetAtGate'),
    LEAVE_AT_DOOR: t('checkoutDropoffLeaveAtDoor'),
  };

  if (isPickup) {
    const dirHref =
      branchLat != null && branchLng != null
        ? directionsUrl({ lat: branchLat, lng: branchLng, name: restaurantName, address: branchAddress ?? undefined })
        : null;
    return (
      <View style={styles.card}>
        <Text style={styles.title}>{stepNumber ? `${stepNumber}. ${t('checkoutPickupFrom')}` : t('checkoutPickupFrom')}</Text>
        <Text style={styles.pickupName}>{restaurantName}</Text>
        {branchAddress ? <Text style={styles.pickupAddr}>{branchAddress}</Text> : null}
        {dirHref ? (
          <TouchableOpacity style={styles.dirBtn} onPress={() => void Linking.openURL(dirHref)} accessibilityRole="link">
            <Icon name="pin" size={14} color={colors.primary} />
            <Text style={styles.actionText}>{t('checkoutDirections')}</Text>
          </TouchableOpacity>
        ) : null}
      </View>
    );
  }

  const baseTitle = layoutMode === 'B' ? t('checkoutDeliverTo') : t('checkoutWhereTitle');
  const titleText = stepNumber ? `${stepNumber}. ${baseTitle}` : baseTitle;

  if (!expanded) {
    const selectedAddr = savedAddresses.find((a) => a.id === selectedAddressId);
    const labelPart = selectedAddr?.label ? `${selectedAddr.label} · ` : '';
    const summary = deliveryAddress.trim()
      ? `${labelPart}${deliveryAddress.trim()} · ${dropoffLabels[dropoffPreference]}`
      : t('checkoutBlockChooseAddress');

    return (
      <TouchableOpacity style={styles.card} onPress={onToggleExpand} accessibilityRole="button">
        <View style={styles.headerRow}>
          <Text style={styles.title}>{titleText}</Text>
          <Text style={styles.actionText}>
            {layoutMode === 'B' ? t('checkoutChangeAction') : t('checkoutEditAction')}
          </Text>
        </View>
        <View style={styles.collapsedBody}>
          {staticMapUrl && !staticMapErr ? (
            <Image
              source={{ uri: staticMapUrl }}
              style={styles.mapThumb}
              onError={() => setStaticMapErr(true)}
            />
          ) : (
            <View style={styles.mapThumbFallback}>
              <Icon name="pin" size={18} color={colors.primary} />
            </View>
          )}
          <Text style={[styles.collapsedText, { flex: 1 }]} numberOfLines={2}>{summary}</Text>
        </View>
      </TouchableOpacity>
    );
  }

  return (
    <View style={styles.card}>
      <View style={styles.headerRow}>
        <Text style={styles.title}>{titleText}</Text>
        {onDone && layoutMode === 'B' ? (
          <TouchableOpacity onPress={onToggleExpand} accessibilityRole="button">
            <Text style={styles.actionText}>{t('commonDone')}</Text>
          </TouchableOpacity>
        ) : null}
      </View>

      {savedAddresses.map((addr) => {
        const active = selectedAddressId === addr.id;
        return (
          <TouchableOpacity
            key={addr.id}
            style={[styles.addrRow, active && styles.addrRowActive]}
            onPress={() => onSelectSavedAddress(addr)}
            accessibilityRole="radio"
            accessibilityState={{ checked: active }}
          >
            <View style={[styles.radio, active && styles.radioActive]}>
              {active ? <View style={styles.radioDot} /> : null}
            </View>
            <View style={styles.addrInfo}>
              <Text style={styles.addrLabel}>{addr.label}</Text>
              <Text style={styles.addrLine} numberOfLines={1}>{addr.streetAddress}</Text>
              {addr.latitude != null && addr.longitude != null ? (
                <Text style={styles.pinHint}>{t('checkoutPinSetOnMap')}</Text>
              ) : null}
            </View>
          </TouchableOpacity>
        );
      })}

      <TouchableOpacity style={styles.addAddrBtn} onPress={() => setShowPinPicker(true)} accessibilityRole="button">
        <Icon name="pin" size={16} color={colors.primary} />
        <Text style={styles.actionText}>{t('checkoutAddNewAddress')}</Text>
      </TouchableOpacity>

      <TextInput
        style={styles.input}
        value={deliveryAddress}
        onChangeText={onChangeDeliveryAddress}
        placeholder={t('checkoutBlockChooseAddress')}
        placeholderTextColor={colors.inputPlaceholder}
      />

      {deliveryPricingMode === 'FIXED_ZONE' && deliveryZones.length > 0 ? (
        <View style={styles.zonesWrap}>
          {deliveryZones.map((zone) => {
            const active = selectedDeliveryZone?.id === zone.id;
            return (
              <TouchableOpacity
                key={zone.id}
                style={[styles.zonePill, active && styles.zonePillActive]}
                onPress={() => onSelectDeliveryZone(zone)}
                accessibilityRole="radio"
                accessibilityState={{ checked: active }}
              >
                <Text style={[styles.zoneText, active && styles.zoneTextActive]}>
                  {zone.zoneName} · {formatMoney(zone.feeTzs)}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      ) : null}

      {isOutsideDeliveryRange && quoteError ? <Text style={styles.errorText}>{quoteError}</Text> : null}

      <Text style={styles.fieldLabel}>{t('checkoutLandmarkLabel')}</Text>
      <TextInput
        style={styles.input}
        value={landmark}
        onChangeText={(txt) => onChangeLandmark(txt.slice(0, 120))}
        maxLength={120}
        placeholder={t('checkoutLandmarkPlaceholder')}
        placeholderTextColor={colors.inputPlaceholder}
      />

      <DropoffChoice value={dropoffPreference} onChange={onChangeDropoffPreference} />

      {layoutMode === 'A' && onDone ? (
        <View style={styles.doneBtnWrap}>
          <Button
            title={t('checkoutContinueBtn')}
            onPress={onDone}
            disabled={!deliveryAddress.trim()}
            variant="secondary"
            fullWidth
          />
        </View>
      ) : null}

      {showPinPicker ? (
        <PinPickerMap
          latitude={(destinationCoords || DAR_ES_SALAAM_DEFAULT_COORDS).latitude}
          longitude={(destinationCoords || DAR_ES_SALAAM_DEFAULT_COORDS).longitude}
          landmark={landmark}
          onChangeLocation={(coords: { latitude: number; longitude: number; landmark?: string }) => {
            onPinSave(coords);
          }}
          onSave={(coords: { latitude: number; longitude: number; landmark?: string }) => {
            onPinSave(coords);
            setShowPinPicker(false);
          }}
        />
      ) : null}
    </View>
  );
};

const createStyles = (colors: ThemeColors, isDark: boolean) =>
  StyleSheet.create({
    card: {
      backgroundColor: colors.card,
      borderRadius: Radii.lg,
      borderWidth: 1,
      borderColor: colors.border,
      padding: Spacing.md,
      marginBottom: Spacing.md,
    },
    headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: Spacing.xs },
    title: { ...Typography.heading3, color: colors.textPrimary },
    actionText: { ...Typography.labelLarge, color: colors.primary },
    collapsedBody: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, marginTop: 4 },
    mapThumb: { width: 52, height: 52, borderRadius: Radii.sm, backgroundColor: colors.surfaceMuted },
    mapThumbFallback: {
      width: 52,
      height: 52,
      borderRadius: Radii.sm,
      backgroundColor: colors.surfaceMuted,
      alignItems: 'center',
      justifyContent: 'center',
    },
    collapsedText: { ...Typography.bodySmall, color: colors.textSecondary },
    pickupName: { ...Typography.bodySemiBold, color: colors.textPrimary, marginTop: 4 },
    pickupAddr: { ...Typography.bodySmall, color: colors.textSecondary, marginTop: 2 },
    dirBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: Spacing.xs },
    addrRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: Spacing.sm,
      padding: Spacing.sm,
      borderRadius: Radii.md,
      borderWidth: 1,
      borderColor: colors.border,
      marginTop: Spacing.xs,
    },
    addrRowActive: {
      borderColor: colors.primary,
      backgroundColor: isDark ? DarkTokens.orangeTint : BrandTokens.orangeTint,
    },
    radio: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: colors.borderStrong, alignItems: 'center', justifyContent: 'center', marginTop: 2 },
    radioActive: { borderColor: colors.primary },
    radioDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.primary },
    addrInfo: { flex: 1 },
    addrLabel: { ...Typography.bodySemiBold, color: colors.textPrimary },
    addrLine: { ...Typography.bodySmall, color: colors.textSecondary },
    pinHint: { ...Typography.caption, color: colors.success, marginTop: 2 },
    addAddrBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: Spacing.sm, marginBottom: Spacing.xs },
    fieldLabel: { ...Typography.labelLarge, color: colors.textPrimary, marginTop: Spacing.sm, marginBottom: 4 },
    input: {
      ...Typography.body,
      color: colors.textPrimary,
      backgroundColor: colors.inputBackground,
      borderWidth: 1,
      borderColor: colors.inputBorder,
      borderRadius: Radii.md,
      paddingHorizontal: Spacing.sm,
      height: 44,
      marginTop: Spacing.xs,
    },
    zonesWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.xs, marginTop: Spacing.sm },
    zonePill: { paddingHorizontal: Spacing.sm, paddingVertical: 8, borderRadius: Radii.pill, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surfaceMuted },
    zonePillActive: { borderColor: colors.primary, backgroundColor: isDark ? DarkTokens.orangeTint : BrandTokens.orangeTint },
    zoneText: { ...Typography.caption, fontWeight: '700', color: colors.textSecondary },
    zoneTextActive: { color: colors.primary },
    errorText: { ...Typography.caption, color: colors.danger, marginTop: Spacing.xs },
    doneBtnWrap: { marginTop: Spacing.md },
  });
