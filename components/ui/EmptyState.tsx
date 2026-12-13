import React from 'react';
import { View, Text, StyleSheet, ViewStyle, StyleProp } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Spacing } from '../../theme/spacing';
import { Typography } from '../../theme/typography';
import { Button } from './Button';
import { EmptyIllustration, EmptyIllustrationKind } from './EmptyIllustrations';
import { useTheme } from '../../context/ThemeContext';
import { useThemedStyles } from '../../hooks/useThemedStyles';
import { ThemeColors } from '../../theme/palettes';

export interface EmptyStateProps {
  title: string;
  message?: string;
  description?: string;
  icon?: keyof typeof Ionicons.glyphMap;
  illustration?: EmptyIllustrationKind;
  actionTitle?: string;
  actionLabel?: string;
  onAction?: () => void;
  style?: StyleProp<ViewStyle>;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  title,
  message,
  description,
  icon = 'map-outline',
  illustration,
  actionTitle,
  actionLabel,
  onAction,
  style,
}) => {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const displayText = description || message || '';
  const buttonText = actionTitle || actionLabel;

  return (
    <View style={[styles.container, style]}>
      {illustration ? (
        <View style={styles.illustrationWrap}>
          <EmptyIllustration kind={illustration} />
        </View>
      ) : (
        <View
          style={[
            styles.iconCircle,
            {
              backgroundColor: colors.surfaceInteractive,
              borderColor: colors.border,
            },
          ]}
        >
          <Ionicons name={icon} size={34} color={colors.primary} />
        </View>
      )}
      <Text style={[styles.title, { color: colors.textPrimary }]}>{title}</Text>
      {displayText ? (
        <Text style={[styles.message, { color: colors.textSecondary }]}>{displayText}</Text>
      ) : null}
      {buttonText && onAction ? (
        <Button
          title={buttonText}
          onPress={onAction}
          variant="primary"
          size="md"
          style={styles.actionBtn}
        />
      ) : null}
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    container: {
      alignItems: 'center',
      justifyContent: 'center',
      padding: Spacing.xl,
    },
    illustrationWrap: {
      marginBottom: Spacing.md,
    },
    iconCircle: {
      width: 72,
      height: 72,
      borderRadius: 36,
      borderWidth: 1,
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: Spacing.md,
    },
    title: {
      ...Typography.H2,
      textAlign: 'center',
      marginBottom: Spacing.xs,
    },
    message: {
      ...Typography.Body,
      textAlign: 'center',
      maxWidth: 320,
      marginBottom: Spacing.lg,
    },
    actionBtn: {
      minWidth: 160,
    },
  });
