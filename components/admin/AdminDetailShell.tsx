import React from 'react';
import { View, Text, ScrollView, StyleSheet, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../context/ThemeContext';
import { useThemedStyles } from '../../hooks/useThemedStyles';
import { ThemeColors } from '../../theme/palettes';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Typography } from '../../theme/typography';

export interface AdminDetailShellProps {
  title: string;
  subtitle?: string;
  onBack?: () => void;
  backLabel?: string;
  summaryCard: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
  maxWidth?: number;
}

/**
 * Standard Admin Detail Page Pattern (Prompt P2-5):
 *   1. Top bar with back navigation + title
 *   2. Summary card on top
 *   3. Scrollable tabs / sections below
 *   4. Fixed action footer at the bottom
 */
export const AdminDetailShell: React.FC<AdminDetailShellProps> = ({
  title,
  subtitle,
  onBack,
  backLabel = 'Back',
  summaryCard,
  children,
  footer,
  maxWidth = 960,
}) => {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);

  return (
    <View style={styles.root}>
      <View style={styles.topBar}>
        {onBack ? (
          <TouchableOpacity
            style={styles.backBtn}
            onPress={onBack}
            accessibilityRole="button"
            accessibilityLabel={backLabel}
          >
            <Ionicons name="arrow-back" size={20} color={colors.textPrimary} />
          </TouchableOpacity>
        ) : null}
        <View style={styles.titleWrap}>
          <Text style={styles.title} numberOfLines={1}>
            {title}
          </Text>
          {subtitle ? (
            <Text style={styles.subtitle} numberOfLines={1}>
              {subtitle}
            </Text>
          ) : null}
        </View>
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[styles.scrollContent, { maxWidth }]}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.summaryWrap}>{summaryCard}</View>
        <View style={styles.sectionsWrap}>{children}</View>
      </ScrollView>

      {footer ? <View style={styles.footer}>{footer}</View> : null}
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    root: {
      flex: 1,
      backgroundColor: colors.appBackground,
    },
    topBar: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.sm,
      paddingHorizontal: Spacing.lg,
      paddingVertical: Spacing.md,
      backgroundColor: colors.surface,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
    },
    backBtn: {
      width: 40,
      height: 40,
      borderRadius: Radii.full,
      backgroundColor: colors.surfaceInteractive,
      alignItems: 'center',
      justifyContent: 'center',
    },
    titleWrap: {
      flex: 1,
      minWidth: 0,
    },
    title: {
      ...Typography.heading,
      color: colors.textPrimary,
    },
    subtitle: {
      ...Typography.caption,
      color: colors.textMuted,
    },
    scroll: {
      flex: 1,
    },
    scrollContent: {
      width: '100%',
      alignSelf: 'center',
      padding: Spacing.lg,
      gap: Spacing.md,
    },
    summaryWrap: {
      width: '100%',
    },
    sectionsWrap: {
      width: '100%',
      gap: Spacing.md,
    },
    footer: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'flex-end',
      gap: Spacing.sm,
      paddingHorizontal: Spacing.lg,
      paddingVertical: Spacing.md,
      backgroundColor: colors.surface,
      borderTopWidth: 1,
      borderTopColor: colors.border,
    },
  });
