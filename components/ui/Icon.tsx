import React from 'react';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../context/ThemeContext';
import { ICON_MAP, IconName, getCuisineIconName } from '../../theme/icons';

export { ICON_MAP, getCuisineIconName };
export type { IconName };

export interface IconProps {
  name: IconName;
  size?: number;
  color?: string;
}

export const Icon: React.FC<IconProps> = ({ name, size = 20, color }) => {
  const { colors } = useTheme();
  const ionName = ICON_MAP[name];
  return <Ionicons name={ionName} size={size} color={color || colors.textPrimary} />;
};
