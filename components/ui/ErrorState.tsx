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
  style?: StyleProp<ViewStyle>;
}

export const ErrorState: React.FC<ErrorStateProps> = ({
  title,
  message,
  onRetry,
  onGoBack,
  retryTitle,
  isOffline = false,
  style,
}) => {
  const { t } = useLanguage();
  const styles = useThemedStyles(createStyles);

  return (
    <View style={[styles.container, style]}>
      <View style={styles.illustrationWrap}>
        <EmptyIllustration kind={isOffline ? 'offline' : 'error'} />
      </View>
      <Text style={styles.title}>{title ?? t('commonErrorDefault')}</Text>
      <Text style={styles.message}>{message}</Text>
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
    illustrationWrap: {
      marginBottom: Spacing.md,
    },
    title: {
      ...Typography.H2,
      color: colors.textPrimary,
      textAlign: 'center',
      marginBottom: Spacing.xs,
    },
    message: {
      ...Typography.Body,
      textAlign: 'center',
      color: colors.textSecondary,
      maxWidth: 320,
      marginBottom: Spacing.lg,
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
