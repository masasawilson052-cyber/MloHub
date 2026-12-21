import React from 'react';
import { StyleSheet, Text, TouchableOpacity } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { useThemedStyles } from '../../hooks/useThemedStyles';
import { ThemeColors } from '../../theme/palettes';
import { Radii } from '../../theme/radius';
import { Spacing } from '../../theme/spacing';
import { Typography } from '../../theme/typography';
import { Icon, IconName } from './Icon';

export interface FilterChipProps {
  label: string;
  selected?: boolean;
  icon?: IconName;
  count?: number;
  onPress: () => void;
}

export const FilterChip: React.FC<FilterChipProps> = ({
  label,
  selected = false,
  icon,
  count,
  onPress,
}) => {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);

  return (
    <TouchableOpacity
      style={[styles.chip, selected ? styles.chipSelected : null]}
      onPress={onPress}
      activeOpacity={0.8}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      accessibilityLabel={label}
    >
      {icon ? (
        <Icon name={icon} size={15} color={selected ? colors.primary : colors.textSecondary} />
      ) : null}
      <Text style={[styles.label, selected ? styles.labelSelected : null]}>
        {label}
        {typeof count === 'number' && count > 0 ? ` (${count})` : ''}
      </Text>
    </TouchableOpacity>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    chip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.xs,
      minHeight: 36,
      paddingHorizontal: Spacing.md,
      paddingVertical: Spacing.xs,
      borderRadius: Radii.full,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    chipSelected: {
      backgroundColor: colors.primarySoft,
      borderColor: colors.primary,
    },
    label: {
      ...Typography.bodyMedium,
      color: colors.textPrimary,
    },
    labelSelected: {
      color: colors.primary,
      fontWeight: '600',
    },
  });
