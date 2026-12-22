import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Line, Circle } from 'react-native-svg';
import { MapPin, Store } from 'lucide-react-native';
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

export const TrackingMap: React.FC<TrackingMapProps> = ({
  restaurantLat,
  restaurantLng: _restaurantLng,
  customerLat,
  customerLng,
  restaurantName = 'Restaurant',
  height = 300,
}) => {
  const { colors } = useTheme();
  const { t } = useLanguage();

  const bg = colors.surfaceMuted;
  const grid = colors.border;

  return (
    <View
      style={[
        styles.container,
        { height, backgroundColor: bg, borderColor: colors.border },
      ]}
      accessibilityLabel={`${restaurantName} route map`}
    >
      <Svg width="100%" height="100%" viewBox="0 0 360 220" preserveAspectRatio="none">
        <Line x1="0" y1="60" x2="360" y2="60" stroke={grid} strokeWidth="1" />
        <Line x1="0" y1="120" x2="360" y2="120" stroke={grid} strokeWidth="1" />
        <Line x1="0" y1="180" x2="360" y2="180" stroke={grid} strokeWidth="1" />
        <Line x1="90" y1="0" x2="90" y2="220" stroke={grid} strokeWidth="1" />
        <Line x1="180" y1="0" x2="180" y2="220" stroke={grid} strokeWidth="1" />
        <Line x1="270" y1="0" x2="270" y2="220" stroke={grid} strokeWidth="1" />
        <Line
          x1="84"
          y1="144"
          x2="276"
          y2="76"
          stroke={colors.primary}
          strokeWidth="3.5"
          strokeDasharray="7 7"
          strokeLinecap="round"
        />
        <Circle cx="84" cy="144" r="6" fill={colors.primary} />
        <Circle cx="276" cy="76" r="6" fill={colors.success} />
      </Svg>

      <View style={[styles.pinBadge, styles.restPin, { backgroundColor: colors.card, borderColor: colors.primary }]}>
        <Store size={14} color={colors.primary} />
        <Text style={[styles.pinText, { color: colors.textPrimary }]} numberOfLines={1}>
          {restaurantName}
        </Text>
      </View>

      <View style={[styles.pinBadge, styles.youPin, { backgroundColor: colors.card, borderColor: colors.success }]}>
        <MapPin size={14} color={colors.success} />
        <Text style={[styles.pinText, { color: colors.textPrimary }]}>
          {restaurantLat && customerLat
            ? `${customerLat.toFixed(3)}, ${customerLng?.toFixed(3)}`
            : t('trackingMapYouPin')}
        </Text>
      </View>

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
    borderWidth: 1,
    position: 'relative',
  },
  pinBadge: {
    position: 'absolute',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 5,
    borderRadius: Radii.pill,
    borderWidth: 1.5,
    maxWidth: 160,
  },
  restPin: {
    left: '12%',
    bottom: '22%',
  },
  youPin: {
    right: '12%',
    top: '22%',
  },
  pinText: {
    ...Typography.caption,
    fontWeight: '700',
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
