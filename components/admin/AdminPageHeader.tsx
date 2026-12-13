import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../context/ThemeContext';
import { useThemedStyles } from '../../hooks/useThemedStyles';
import { ThemeColors } from '../../theme/palettes';
import { Spacing } from '../../theme/spacing';
import { Typography } from '../../theme/typography';

export interface AdminPageHeaderProps {
  title: string;
  breadcrumbs: string[];
  subtitle?: string;
  primaryAction?: React.ReactNode;
}

export const AdminPageHeader: React.FC<AdminPageHeaderProps> = ({
  title,
  breadcrumbs,
  subtitle,
  primaryAction,
}) => {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);

  return (
    <View style={styles.container}>
      <View style={styles.leftCol}>
        <View style={styles.breadcrumbRow} accessibilityRole="text">
          {breadcrumbs.map((crumb, idx) => (
            <React.Fragment key={`${crumb}-${idx}`}>
              {idx > 0 ? (
                <Ionicons name="chevron-forward" size={12} color={colors.textMuted} />
              ) : null}
              <Text
                style={[
                  styles.crumbText,
                  idx === breadcrumbs.length - 1 && styles.crumbCurrent,
                ]}
                numberOfLines={1}
              >
                {crumb}
              </Text>
            </React.Fragment>
          ))}
        </View>
        <Text style={styles.title} numberOfLines={1}>
          {title}
        </Text>
        {subtitle ? (
          <Text style={styles.subtitle} numberOfLines={2}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {primaryAction ? <View style={styles.actionSlot}>{primaryAction}</View> : null}
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    container: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: Spacing.lg,
      paddingVertical: Spacing.md,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
      backgroundColor: colors.surface,
      gap: Spacing.md,
    },
    leftCol: {
      flex: 1,
      minWidth: 0,
      gap: Spacing.xxs,
    },
    breadcrumbRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.xxs,
      flexWrap: 'wrap',
    },
    crumbText: {
      ...Typography.caption,
      color: colors.textMuted,
    },
    crumbCurrent: {
      color: colors.primary,
      fontWeight: '600',
    },
    title: {
      ...Typography.title,
      color: colors.textPrimary,
    },
    subtitle: {
      ...Typography.bodySmall,
      color: colors.textSecondary,
    },
    actionSlot: {
      flexShrink: 0,
    },
  });
