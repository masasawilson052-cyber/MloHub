import React, { useMemo, useState } from 'react';
import { Image as ExpoImage } from 'expo-image';
import { StyleProp, StyleSheet, Text, View, ViewStyle } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { useConnection } from '../../hooks/useConnection';
import { Radii } from '../../theme/radius';
import { Typography } from '../../theme/typography';
import {
  AppImagePreset,
  IMAGE_PRESET_CONFIG,
  buildTransformedImageUri,
} from '../../utils/imagePresets';

export { AppImagePreset, IMAGE_PRESET_CONFIG, buildTransformedImageUri };

export interface AppImageProps {
  source?: string | null;
  preset?: AppImagePreset;
  aspectRatio?: number;
  transformWidthPx?: number;
  borderRadius?: number;
  style?: StyleProp<ViewStyle>;
  fallbackName?: string;
  accessibilityLabel?: string;
  decorative?: boolean;
  belowFold?: boolean;
  recyclingKey?: string;
  contentFit?: 'cover' | 'contain' | 'fill' | 'none' | 'scale-down';
}

export function getInitialLetter(name?: string | null): string {
  const clean = String(name || '').trim();
  if (!clean) return 'M';
  return clean[0].toUpperCase();
}

export const AppImage: React.FC<AppImageProps> = ({
  source,
  preset = 'dishCard',
  aspectRatio,
  transformWidthPx,
  borderRadius = Radii.md,
  style,
  fallbackName,
  accessibilityLabel,
  decorative = false,
  belowFold = false,
  recyclingKey,
  contentFit = 'cover',
}) => {
  const { colors } = useTheme();
  const { isSlow } = useConnection();
  const [hasError, setHasError] = useState(false);

  const presetCfg = IMAGE_PRESET_CONFIG[preset];
  const resolvedAspect = aspectRatio ?? presetCfg.aspectRatio;
  const resolvedWidth = Math.min(1080, transformWidthPx ?? presetCfg.widthPx);
  const rawUri = typeof source === 'string' ? source.trim() : '';

  const { fullUri, tinyUri } = useMemo(() => {
    if (!rawUri) return { fullUri: null, tinyUri: null };
    return {
      fullUri: buildTransformedImageUri(rawUri, resolvedWidth),
      tinyUri: buildTransformedImageUri(rawUri, 24, 30),
    };
  }, [rawUri, resolvedWidth]);

  const effectiveUri = isSlow && belowFold ? tinyUri : fullUri;
  const letter = getInitialLetter(fallbackName || accessibilityLabel);

  if (!effectiveUri || hasError) {
    return (
      <View
        style={[
          styles.letterTile,
          {
            aspectRatio: resolvedAspect,
            borderRadius,
            backgroundColor: colors.primarySoft,
          },
          style,
        ]}
        accessibilityElementsHidden={decorative}
        accessibilityLabel={decorative ? undefined : accessibilityLabel || fallbackName}
      >
        <Text style={[styles.letterText, { color: colors.primary }]}>{letter}</Text>
      </View>
    );
  }

  return (
    <View
      style={[
        styles.wrap,
        {
          aspectRatio: resolvedAspect,
          borderRadius,
          backgroundColor: colors.surfaceMuted,
        },
        style,
      ]}
    >
      <ExpoImage
        source={{ uri: effectiveUri }}
        placeholder={tinyUri ? { uri: tinyUri } : undefined}
        placeholderContentFit={contentFit}
        blurRadius={isSlow && belowFold ? 8 : 0}
        transition={200}
        cachePolicy="memory-disk"
        recyclingKey={recyclingKey || rawUri}
        contentFit={contentFit}
        onError={() => setHasError(true)}
        style={[StyleSheet.absoluteFill, { borderRadius }]}
        accessibilityLabel={decorative ? undefined : accessibilityLabel || fallbackName}
        accessible={!decorative}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: {
    overflow: 'hidden',
    width: '100%',
  },
  letterTile: {
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  letterText: {
    ...Typography.heading,
  },
});
