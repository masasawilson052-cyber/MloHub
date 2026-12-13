import React from 'react';
import {
  TouchableOpacity,
  StyleSheet,
  ViewStyle,
  StyleProp,
  ActivityIndicator,
} from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { useThemedStyles } from '../../hooks/useThemedStyles';
import { ThemeColors } from '../../theme/palettes';

export type IconButtonVariant = 'primary' | 'secondary' | 'outline' | 'ghost' | 'surface';

export interface IconButtonProps {
  icon: React.ReactNode;
  onPress: () => void;
  variant?: IconButtonVariant;
  size?: number;
  disabled?: boolean;
  loading?: boolean;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel: string;
}

export const IconButton: React.FC<IconButtonProps> = ({
  icon,
  onPress,
  variant = 'ghost',
  size = 48,
  disabled = false,
  loading = false,
  style,
  accessibilityLabel,
}) => {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const hitSize = Math.max(48, size);

  const variantStyle: ViewStyle =
    variant === 'primary'
      ? { backgroundColor: colors.primaryCta }
      : variant === 'secondary'
      ? { backgroundColor: colors.primarySoft }
      : variant === 'surface'
      ? { backgroundColor: colors.surfaceInteractive, borderWidth: 1, borderColor: colors.border }
      : variant === 'outline'
      ? { backgroundColor: colors.transparent, borderWidth: 1.5, borderColor: colors.borderStrong }
      : { backgroundColor: colors.transparent };

  return (
    <TouchableOpacity
      style={[
        styles.base,
        { width: hitSize, height: hitSize, borderRadius: hitSize / 2 },
        variantStyle,
        disabled && styles.disabled,
        style,
      ]}
      onPress={onPress}
      disabled={disabled || loading}
      activeOpacity={0.7}
      accessible
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      hitSlop={{ top: 4, bottom: 4, left: 4, right: 4 }}
    >
      {loading ? (
        <ActivityIndicator
          size="small"
          color={variant === 'primary' ? colors.onPrimary : colors.primary}
        />
      ) : (
        icon
      )}
    </TouchableOpacity>
  );
};

const createStyles = (_colors: ThemeColors) =>
  StyleSheet.create({
    base: {
      alignItems: 'center',
      justifyContent: 'center',
      minWidth: 48,
      minHeight: 48,
    },
    disabled: {
      opacity: 0.5,
    },
  });
