import React, { useEffect, useMemo, useState } from 'react';
import { Image as ExpoImage } from 'expo-image';
import { StyleProp, StyleSheet, Text, View, ViewStyle } from 'react-native';
import { isImageTransformsEnabled } from '../../config/images';
import { useTheme } from '../../context/ThemeContext';
import { useConnection } from '../../hooks/useConnection';
import { log } from '../../lib/log';
import { Radii } from '../../theme/radius';
import { Typography } from '../../theme/typography';
import {
  AppImagePreset,
  IMAGE_PRESET_CONFIG,
  buildTransformedImageUri,
  resolveImageFallbackOnError,
} from '../../utils/imagePresets';
import { Icon } from './Icon';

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

let warnedTransformFailure = false;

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
  const [forcePlain, setForcePlain] = useState(false);

  const presetCfg = IMAGE_PRESET_CONFIG[preset];
  const resolvedAspect = aspectRatio ?? presetCfg.aspectRatio;
  const resolvedWidth = Math.min(1080, transformWidthPx ?? presetCfg.widthPx);
  const rawUri = typeof source === 'string' ? source.trim() : '';
  const transformsOn = isImageTransformsEnabled() && !forcePlain;

  useEffect(() => {
    setHasError(false);
    setForcePlain(false);
  }, [rawUri]);

  const { fullUri, tinyUri } = useMemo(() => {
    if (!rawUri) return { fullUri: null, tinyUri: null };
    return {
      fullUri: buildTransformedImageUri(rawUri, resolvedWidth, 75, transformsOn),
      tinyUri: transformsOn ? buildTransformedImageUri(rawUri, 24, 30, true) : null,
    };
  }, [rawUri, resolvedWidth, transformsOn]);

  const effectiveUri = isSlow && belowFold && tinyUri ? tinyUri : fullUri;
  const letter = getInitialLetter(fallbackName || accessibilityLabel);

  const handleImageError = () => {
    const next = resolveImageFallbackOnError({
      rawUri,
      currentUri: effectiveUri || '',
    });
    if (next.usedPlainFallback) {
      if (!warnedTransformFailure) {
        warnedTransformFailure = true;
        log.warn('[MH-IMG-TRANSFORM] Image transform failed; falling back to plain object URL.');
      }
      setForcePlain(true);
      return;
    }
    setHasError(true);
  };

  if (!effectiveUri || hasError) {
    return (
      <View
        style={[
          styles.letterTile,
          {
            aspectRatio: resolvedAspect,
            borderRadius,
            backgroundColor: preset === 'logo' ? colors.primarySoft : colors.surfaceMuted,
          },
          style,
        ]}
        accessibilityElementsHidden={decorative}
        accessibilityLabel={decorative ? undefined : accessibilityLabel || fallbackName}
      >
        {preset === 'logo' ? (
          <Text style={[styles.letterText, { color: colors.primary }]}>{letter}</Text>
        ) : (
          <Icon name="food" size={24} color={colors.textMuted} />
        )}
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
        blurRadius={isSlow && belowFold && tinyUri ? 8 : 0}
        transition={200}
        cachePolicy="memory-disk"
        recyclingKey={recyclingKey || rawUri}
        contentFit={contentFit}
        onError={handleImageError}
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
