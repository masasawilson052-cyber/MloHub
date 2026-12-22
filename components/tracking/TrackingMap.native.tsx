import React, { useEffect, useRef } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import MapView, { Marker, Polyline, PROVIDER_GOOGLE } from 'react-native-maps';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { Radii } from '../../theme/radius';
import { Spacing } from '../../theme/spacing';
import { Typography } from '../../theme/typography';

export interface TrackingMapProps {
  restaurantLat?: number;
  restaurantLng?: number;
  customerLat?: number;
  customerLng?: number;
  restaurantName?: string;
  height?: number;
}

const DAR_DEFAULT = { latitude: -6.7924, longitude: 39.2083 };

export const TrackingMap: React.FC<TrackingMapProps> = ({
  restaurantLat,
  restaurantLng,
  customerLat,
  customerLng,
  restaurantName = 'Restaurant',
  height = 300,
}) => {
  const { colors, isDark } = useTheme();
  const { t } = useLanguage();
  const mapRef = useRef<MapView | null>(null);

  const darkMapStyle = [
    { elementType: 'geometry', stylers: [{ color: colors.background }] },
    { elementType: 'labels.text.fill', stylers: [{ color: colors.textSecondary }] },
    { elementType: 'labels.text.stroke', stylers: [{ color: colors.background }] },
    { featureType: 'road', elementType: 'geometry', stylers: [{ color: colors.border }] },
    { featureType: 'water', elementType: 'geometry', stylers: [{ color: colors.surface }] },
  ];

  const restCoord = {
    latitude: restaurantLat ?? DAR_DEFAULT.latitude,
    longitude: restaurantLng ?? DAR_DEFAULT.longitude,
  };
  const custCoord = {
    latitude: customerLat ?? (restaurantLat ? restaurantLat + 0.012 : DAR_DEFAULT.latitude + 0.012),
    longitude: customerLng ?? (restaurantLng ? restaurantLng + 0.012 : DAR_DEFAULT.longitude + 0.012),
  };

  useEffect(() => {
    const timer = setTimeout(() => {
      mapRef.current?.fitToCoordinates([restCoord, custCoord], {
        edgePadding: { top: 56, right: 56, bottom: 56, left: 56 },
        animated: true,
      });
    }, 150);
    return () => clearTimeout(timer);
  }, [restCoord.latitude, restCoord.longitude, custCoord.latitude, custCoord.longitude]);

  return (
    <View style={[styles.container, { height, backgroundColor: colors.surfaceMuted }]}>
      <MapView
        ref={mapRef}
        style={StyleSheet.absoluteFill}
        provider={Platform.OS === 'android' ? PROVIDER_GOOGLE : undefined}
        customMapStyle={isDark ? darkMapStyle : undefined}
        userInterfaceStyle={isDark ? 'dark' : 'light'}
        initialRegion={{
          latitude: (restCoord.latitude + custCoord.latitude) / 2,
          longitude: (restCoord.longitude + custCoord.longitude) / 2,
          latitudeDelta: 0.03,
          longitudeDelta: 0.03,
        }}
      >
        <Marker coordinate={restCoord} title={restaurantName} pinColor={colors.primary} />
        <Marker coordinate={custCoord} title="You" pinColor={colors.success} />
        <Polyline
          coordinates={[restCoord, custCoord]}
          strokeColor={colors.primary}
          strokeWidth={3}
          lineDashPattern={[6, 6]}
        />
      </MapView>

      {__DEV__ ? (
        <View style={[styles.devBadge, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Text style={[styles.devText, { color: colors.textSecondary }]}>
            {t('trackingDevLiveRiderNote')}
          </Text>
        </View>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    width: '100%',
    borderRadius: Radii.lg,
    overflow: 'hidden',
    position: 'relative',
  },
  devBadge: {
    position: 'absolute',
    top: Spacing.sm,
    left: Spacing.sm,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 4,
    borderRadius: Radii.pill,
    borderWidth: 1,
  },
  devText: {
    ...Typography.labelSmall,
    fontWeight: '600',
  },
});
