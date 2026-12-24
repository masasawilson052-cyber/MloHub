import React, { useMemo } from 'react';
import { Linking, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { buildGoogleMapsDirectionsUrl, computeRouteDistanceKm } from '../../config/maps';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { Radii } from '../../theme/radius';
import { Spacing } from '../../theme/spacing';
import { Typography } from '../../theme/typography';
import { Icon } from '../ui';

export interface TrackingRouteCardProps {
  restaurantName: string;
  customerLabel?: string;
  restaurantLat?: number;
  restaurantLng?: number;
  customerLat?: number;
  customerLng?: number;
  height?: number;
}

export const TrackingRouteCard: React.FC<TrackingRouteCardProps> = ({
  restaurantName,
  customerLabel,
  restaurantLat,
  restaurantLng,
  customerLat,
  customerLng,
  height = 240,
}) => {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const distanceKm = computeRouteDistanceKm(
    restaurantLat,
    restaurantLng,
    customerLat,
    customerLng
  );
  const mapsUrl = buildGoogleMapsDirectionsUrl(customerLat, customerLng, customerLabel || restaurantName);

  return (
    <View style={[styles.card, { minHeight: Math.min(height, 200) }]}>
      <View style={styles.routeRow}>
        <View style={styles.endpoint}>
          <View style={[styles.dot, { backgroundColor: colors.primary }]}>
            <Icon name="food" size={14} color={colors.onPrimary} />
          </View>
          <Text style={styles.endpointText} numberOfLines={1}>
            {restaurantName}
          </Text>
        </View>

        <View style={styles.dottedWrap}>
          <View style={styles.dottedLine} />
          {distanceKm != null ? (
            <Text style={styles.distPill}>{`${distanceKm.toFixed(1)} km`}</Text>
          ) : null}
        </View>

        <View style={styles.endpoint}>
          <View style={[styles.dot, { backgroundColor: colors.success }]}>
            <Icon name="home" size={14} color={colors.onPrimary} />
          </View>
          <Text style={styles.endpointText} numberOfLines={1}>
            {customerLabel || t('trackingMapYouPin')}
          </Text>
        </View>
      </View>

      <TouchableOpacity
        style={styles.mapsBtn}
        onPress={() => {
          void Linking.openURL(mapsUrl).catch(() => {});
        }}
        accessibilityRole="button"
        accessibilityLabel={t('trackingOpenInMaps')}
      >
        <Icon name="pin" size={15} color={colors.primary} />
        <Text style={styles.mapsBtnText}>{t('trackingOpenInMaps')}</Text>
      </TouchableOpacity>
    </View>
  );
};

const createStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    card: {
      width: '100%',
      borderRadius: Radii.lg,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.card,
      padding: Spacing.md,
      justifyContent: 'space-between',
      gap: Spacing.md,
    },
    routeRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.xs,
    },
    endpoint: {
      flex: 1,
      alignItems: 'center',
      gap: 6,
    },
    dot: {
      width: 32,
      height: 32,
      borderRadius: 16,
      alignItems: 'center',
      justifyContent: 'center',
    },
    endpointText: {
      ...Typography.caption,
      fontWeight: '700',
      color: colors.textPrimary,
      textAlign: 'center',
    },
    dottedWrap: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      position: 'relative',
    },
    dottedLine: {
      width: '100%',
      borderStyle: 'dashed',
      borderTopWidth: 2,
      borderColor: colors.borderStrong,
    },
    distPill: {
      ...Typography.caption,
      fontWeight: '700',
      color: colors.textSecondary,
      backgroundColor: colors.surfaceMuted,
      paddingHorizontal: 8,
      paddingVertical: 2,
      borderRadius: Radii.full,
      marginTop: 6,
    },
    mapsBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      paddingVertical: 10,
      borderRadius: Radii.md,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surfaceInteractive,
    },
    mapsBtnText: {
      ...Typography.labelLarge,
      color: colors.primary,
      fontWeight: '700',
    },
  });
