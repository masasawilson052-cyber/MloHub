import React from 'react';
import { StyleProp, ViewStyle } from 'react-native';
import { Radii } from '../../theme/radius';
import { AppImage } from './AppImage';

export interface DishImageProps {
  uri?: string | null;
  aspectRatio?: number;
  height?: number;
  width?: number | `${number}%`;
  style?: StyleProp<ViewStyle>;
  fallbackName?: string;
  borderRadius?: number;
}

export const DishImage: React.FC<DishImageProps> = ({
  uri,
  aspectRatio = 16 / 9,
  height,
  width = '100%',
  style,
  fallbackName,
  borderRadius = Radii.md,
}) => {
  return (
    <AppImage
      source={uri}
      preset="dishCard"
      aspectRatio={aspectRatio}
      borderRadius={borderRadius}
      fallbackName={fallbackName}
      style={[{ width, ...(height != null ? { height } : {}) }, style]}
    />
  );
};
