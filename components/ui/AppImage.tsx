import React, { useState, useMemo } from 'react';
import {
  View,
  Image as RNImage,
  StyleSheet,
  StyleProp,
  ViewStyle,
  ImageSourcePropType,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Radii } from '../../theme/radius';
import { useTheme } from '../../context/ThemeContext';
import { useThemedStyles } from '../../hooks/useThemedStyles';
import { ThemeColors } from '../../theme/palettes';
import {
  AppImagePreset,
  IMAGE_PRESET_CONFIG,
  buildTransformedImageUri,
} from '../../utils/imagePresets';

export { AppImagePreset, IMAGE_PRESET_CONFIG, buildTransformedImageUri };

export interface AppImageProps {
  source?: ImageSourcePropType | string | null;
  preset?: AppImagePreset;
  aspectRatio?: number;
  transformWidthPx?: number;
  borderRadius?: number;
  style?: StyleProp<ViewStyle>;
  fallbackIcon?: keyof typeof Ionicons.glyphMap;
  accessibilityLabel?: string;
  resizeMode?: 'cover' | 'contain' | 'stretch' | 'center';
}

export const AppImage: React.FC<AppImageProps> = ({
  source,
  preset = 'dishCard',
  aspectRatio,
  transformWidthPx,
  borderRadius = Radii.md,
  style,
  fallbackIcon = 'restaurant-outline',
  accessibilityLabel = 'Image',
  resizeMode = 'cover',
}) => {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const [hasError, setHasError] = useState(false);
  const [isLoading, setIsLoading] = useState(true);

  const presetCfg = IMAGE_PRESET_CONFIG[preset];
  const resolvedAspect = aspectRatio ?? presetCfg.aspectRatio;
  const resolvedWidth = transformWidthPx ?? presetCfg.widthPx;

  const imageUri = useMemo(() => {
    if (typeof source !== 'string' || source.trim().length === 0) return null;
    return { uri: buildTransformedImageUri(source.trim(), resolvedWidth) };
  }, [source, resolvedWidth]);

  if (!imageUri || hasError) {
    return (
      <View
        style={[styles.placeholder, { aspectRatio: resolvedAspect, borderRadius }, style]}
        accessible={true}
        accessibilityRole="image"
        accessibilityLabel={`${accessibilityLabel} placeholder`}
      >
        <Ionicons name={fallbackIcon} size={28} color={colors.primary} />
      </View>
    );
  }

  return (
    <View style={[styles.container, { aspectRatio: resolvedAspect, borderRadius }, style]}>
      <RNImage
        source={imageUri}
        style={[StyleSheet.absoluteFill, { borderRadius }]}
        resizeMode={resizeMode}
        onLoadStart={() => setIsLoading(true)}
        onLoadEnd={() => setIsLoading(false)}
        onError={() => {
          setIsLoading(false);
          setHasError(true);
        }}
        accessible={true}
        accessibilityRole="image"
        accessibilityLabel={accessibilityLabel}
      />
      {isLoading ? (
        <View style={[styles.loadingOverlay, { borderRadius }]}>
          <Ionicons name={fallbackIcon} size={22} color={colors.textMuted} />
        </View>
      ) : null}
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    container: {
      width: '100%',
      backgroundColor: colors.surfaceInteractive,
      overflow: 'hidden',
      position: 'relative',
    },
    placeholder: {
      width: '100%',
      backgroundColor: colors.primarySoft,
      alignItems: 'center',
      justifyContent: 'center',
      overflow: 'hidden',
    },
    loadingOverlay: {
      ...StyleSheet.absoluteFill,
      backgroundColor: colors.surfaceInteractive,
      alignItems: 'center',
      justifyContent: 'center',
    },
  });
