import React from 'react';
import { StyleProp, StyleSheet, Text, View, ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { useThemedStyles } from '../../hooks/useThemedStyles';
import { ICON_MAP, IconName } from '../../theme/icons';
import { ThemeColors } from '../../theme/palettes';
import { Spacing } from '../../theme/spacing';
import { Typography } from '../../theme/typography';
import { Button } from './Button';
import { EmptyIllustration, EmptyIllustrationKind } from './EmptyIllustrations';
import { Icon, resolveIconName } from './Icon';

export interface EmptyStateProps {
  title?: string;
  message?: string;
  description?: string;
  icon?: IconName | keyof typeof Ionicons.glyphMap;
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
  icon = 'pin',
  illustration,
  actionTitle,
  actionLabel,
  onAction,
  style,
}) => {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const styles = useThemedStyles(createStyles);
  const resolvedTitle = title ?? t('commonEmptyDefault');
  const displayText = description || message || '';
  const buttonText = actionTitle || actionLabel;
  const isLucideIcon = typeof icon === 'string' && icon in ICON_MAP;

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
          {isLucideIcon ? (
            <Icon name={icon as IconName} size={32} color={colors.primary} />
          ) : (
            <Icon
              name={resolveIconName(String(icon as keyof typeof Ionicons.glyphMap))}
              size={34}
              color={colors.primary}
            />
          )}
        </View>
      )}
      <Text style={[styles.title, { color: colors.textPrimary }]}>{resolvedTitle}</Text>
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

const createStyles = (_colors: ThemeColors) =>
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
