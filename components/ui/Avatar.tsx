import { useThemedStyles } from '../../hooks/useThemedStyles';
import React from 'react';
import { View, Text, Image, StyleSheet, StyleProp, ViewStyle, ImageSourcePropType } from 'react-native';
import { AppImage } from './AppImage';
import { Colors } from '../../theme/colors';
import { Typography } from '../../theme/typography';

import { useTheme } from '../../context/ThemeContext';
import { ThemeColors, lightColors } from '../../theme/palettes';

export type AvatarSize = 'sm' | 'md' | 'lg' | 'xl';

export interface AvatarProps {
  source?: ImageSourcePropType | string | null;
  name?: string;
  size?: AvatarSize;
  style?: StyleProp<ViewStyle>;
}

const SIZE_MAP: Record<AvatarSize, number> = {
  sm: 32,
  md: 40,
  lg: 56,
  xl: 72,
};

export const Avatar: React.FC<AvatarProps> = ({
  source,
  name,
  size = 'md',
  style,
}) => {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const dimension = SIZE_MAP[size];
  const borderRadius = dimension / 2;

  const getInitials = (str?: string): string => {
    if (!str) return 'M';
    const parts = str.trim().split(/\s+/);
    if (parts.length >= 2) {
      return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
    }
    return str.slice(0, 2).toUpperCase();
  };

  const imageUri = typeof source === 'string' ? { uri: source } : source;

  return (
    <View
      style={[
        styles.base,
        {
          width: dimension,
          height: dimension,
          borderRadius,
        },
        style,
      ]}
      accessible={true}
      accessibilityRole="image"
      accessibilityLabel={name ? `Avatar for ${name}` : 'User avatar'}
    >
      {typeof source === 'string' && source.trim().length > 0 ? (
        <AppImage
          source={source}
          preset="logo"
          fallbackName={name}
          borderRadius={borderRadius}
          style={{ width: dimension, height: dimension }}
        />
      ) : imageUri ? (
        <Image
          source={imageUri}
          style={{ width: dimension, height: dimension, borderRadius }}
          resizeMode="cover"
        />
      ) : (
        <Text
          style={[
            styles.initials,
            size === 'sm' && styles.initialsSm,
            size === 'lg' && styles.initialsLg,
            size === 'xl' && styles.initialsXl,
          ]}
        >
          {getInitials(name)}
        </Text>
      )}
    </View>
  );
};

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  base: {
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  initials: {
    ...Typography.labelLarge,
    color: colors.onPrimary,
    fontWeight: '700',
  },
  initialsSm: {
    fontSize: Typography.caption.fontSize,
  },
  initialsLg: {
    fontSize: Typography.heading.fontSize,
  },
  initialsXl: {
    fontSize: Typography.title.fontSize,
  },
});
