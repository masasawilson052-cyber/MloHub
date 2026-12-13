import React from 'react';
import { View, Text, TextInput, StyleSheet, Platform } from 'react-native';
import { Icon } from './Icon';
import { useThemedStyles } from '../../hooks/useThemedStyles';
import { useTheme } from '../../context/ThemeContext';
import { ThemeColors } from '../../theme/palettes';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Typography } from '../../theme/typography';

export interface PhoneFieldProps {
  label?: string;
  value: string;
  onChangeText: (value: string) => void;
  placeholder?: string;
  hint?: string;
  error?: string | null;
  editable?: boolean;
  onSubmitEditing?: () => void;
}

export const PhoneField: React.FC<PhoneFieldProps> = ({
  label,
  value,
  onChangeText,
  placeholder = '0754 123 456',
  hint,
  error,
  editable = true,
  onSubmitEditing,
}) => {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);

  return (
    <View style={styles.wrap}>
      {label ? <Text style={styles.label}>{label}</Text> : null}
      <View style={[styles.row, error ? styles.rowError : null]}>
        <View style={styles.prefixChip}>
          <Icon name="globe" size={14} color={colors.textSecondary} />
          <Text style={styles.prefixText}>+255</Text>
        </View>
        <TextInput
          style={styles.input}
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={colors.inputPlaceholder}
          keyboardType="phone-pad"
          autoComplete="tel"
          textContentType="telephoneNumber"
          editable={editable}
          onSubmitEditing={onSubmitEditing}
          accessibilityLabel={label || placeholder}
        />
      </View>
      {error ? (
        <Text style={styles.errorText}>{error}</Text>
      ) : hint ? (
        <Text style={styles.hintText}>{hint}</Text>
      ) : null}
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    wrap: { gap: Spacing.xs },
    label: { ...Typography.label, color: colors.textPrimary },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      minHeight: 48,
      borderWidth: 1.5,
      borderColor: colors.inputBorder,
      borderRadius: Radii.md,
      backgroundColor: colors.inputBackground,
      paddingHorizontal: Spacing.sm,
      gap: Spacing.sm,
    },
    rowError: { borderColor: colors.danger },
    prefixChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.xs,
      backgroundColor: colors.surfaceInteractive,
      paddingHorizontal: Spacing.sm,
      paddingVertical: Spacing.xs,
      borderRadius: Radii.sm,
    },
    prefixText: { ...Typography.bodySemiBold, color: colors.textPrimary },
    input: {
      flex: 1,
      ...Typography.bodyLarge,
      color: colors.textPrimary,
      paddingVertical: Spacing.sm,
      ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : {}),
    },
    hintText: { ...Typography.caption, color: colors.textMuted },
    errorText: { ...Typography.caption, color: colors.danger },
  });
