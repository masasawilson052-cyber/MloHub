import React from 'react';
import { View, Text, StyleSheet, ViewStyle, StyleProp } from 'react-native';
import { Spacing } from '../../theme/spacing';
import { Typography } from '../../theme/typography';
import { Button } from './Button';
import { EmptyIllustration } from './EmptyIllustrations';
import { useThemedStyles } from '../../hooks/useThemedStyles';
import { ThemeColors } from '../../theme/palettes';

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
  title = 'Something went wrong',
  message,
  onRetry,
  onGoBack,
  retryTitle = 'Try again',
  isOffline = false,
  style,
}) => {
  const styles = useThemedStyles(createStyles);
  return (
    <View style={[styles.container, style]}>
      <View style={styles.illustrationWrap}>
        <EmptyIllustration kind={isOffline ? 'offline' : 'error'} />
      </View>
      <Text style={styles.title}>{title}</Text>
      <Text style={styles.message}>{message}</Text>
      <View style={styles.buttonRow}>
        {onGoBack ? (
          <Button
            title="Go back"
            onPress={onGoBack}
            variant="outline"
            size="md"
            style={styles.btn}
          />
        ) : null}
        {onRetry ? (
          <Button
            title={retryTitle}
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
  });
