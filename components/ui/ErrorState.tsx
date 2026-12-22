import React from 'react';
import { StyleProp, StyleSheet, Text, View, ViewStyle } from 'react-native';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { useThemedStyles } from '../../hooks/useThemedStyles';
import { ThemeColors } from '../../theme/palettes';
import { Radii } from '../../theme/radius';
import { Spacing } from '../../theme/spacing';
import { Typography } from '../../theme/typography';
import { Button } from './Button';
import { EmptyIllustration } from './EmptyIllustrations';
import { Icon } from './Icon';

export interface ErrorStateProps {
  title?: string;
  message: string;
  onRetry?: () => void;
  onGoBack?: () => void;
  retryTitle?: string;
  isOffline?: boolean;
  compact?: boolean;
  style?: StyleProp<ViewStyle>;
}

export const ErrorState: React.FC<ErrorStateProps> = ({
  title,
  message,
  onRetry,
  onGoBack,
  retryTitle,
  isOffline = false,
  compact = false,
  style,
}) => {
  const { t } = useLanguage();
  const styles = useThemedStyles(createStyles);

  return (
    <View style={[styles.container, compact && styles.compactContainer, style]}>
      {!compact ? (
        <View style={styles.illustrationWrap}>
          <EmptyIllustration kind={isOffline ? 'offline' : 'error'} />
        </View>
      ) : null}
      <Text style={compact ? styles.compactTitle : styles.title}>{title ?? t('commonErrorDefault')}</Text>
      <Text style={compact ? styles.compactMessage : styles.message}>{message}</Text>
      <View style={styles.buttonRow}>
        {onGoBack ? (
          <Button
            title={t('commonGoBack')}
            onPress={onGoBack}
            variant="outline"
            size="md"
            style={styles.btn}
          />
        ) : null}
        {onRetry ? (
          <Button
            title={retryTitle ?? t('commonRetry')}
            onPress={onRetry}
            variant="primary"
            size="md"
            style={styles.btn}
          />
        ) : null}
      </View>
    </View>
  );
};

export interface OfflineBannerProps {
  message?: string;
  onRetry?: () => void;
  style?: StyleProp<ViewStyle>;
}

export const OfflineBanner: React.FC<OfflineBannerProps> = ({
  message,
  onRetry,
  style,
}) => {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const styles = useThemedStyles(createStyles);

  return (
    <View style={[styles.offlineBanner, style]} accessibilityRole="alert">
      <Icon name="warning" size={18} color={colors.warning} />
      <Text style={styles.offlineText}>{message ?? t('commonOfflineBanner')}</Text>
      {onRetry ? (
        <Button
          title={t('commonRetry')}
          onPress={onRetry}
          variant="tertiary"
          size="sm"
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
    compactContainer: {
      paddingVertical: Spacing.md,
      paddingHorizontal: Spacing.md,
    },
    illustrationWrap: {
      marginBottom: Spacing.md,
    },
    title: {
      ...Typography.H2,
      color: colors.textPrimary,
      textAlign: 'center',
      marginBottom: Spacing.xs,
    },
    compactTitle: {
      ...Typography.bodySemiBold,
      color: colors.textPrimary,
      textAlign: 'center',
      marginBottom: 4,
    },
    message: {
      ...Typography.Body,
      textAlign: 'center',
      color: colors.textSecondary,
      maxWidth: 320,
      marginBottom: Spacing.lg,
    },
    compactMessage: {
      ...Typography.caption,
      textAlign: 'center',
      color: colors.textSecondary,
      maxWidth: 280,
      marginBottom: Spacing.sm,
    },
    buttonRow: {
      flexDirection: 'row',
      gap: Spacing.sm,
    },
    btn: {
      minWidth: 120,
    },
    offlineBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.sm,
      paddingHorizontal: Spacing.md,
      paddingVertical: Spacing.sm,
      backgroundColor: colors.warningSoft,
      borderRadius: Radii.md,
      borderWidth: 1,
      borderColor: colors.warning,
    },
    offlineText: {
      ...Typography.bodySmall,
      color: colors.textPrimary,
      flex: 1,
    },
  });
