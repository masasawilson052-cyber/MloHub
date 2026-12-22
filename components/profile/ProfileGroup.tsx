import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { Radii } from '../../theme/radius';
import { Spacing } from '../../theme/spacing';
import { Typography } from '../../theme/typography';
import { Card } from '../ui/Card';
import { Icon, IconName } from '../ui/Icon';

export interface ProfileGroupRowItem {
  key: string;
  icon: IconName;
  title: string;
  subtitle?: string;
  onPress: () => void;
  selected?: boolean;
}

export interface ProfileGroupProps {
  title?: string;
  rows: ProfileGroupRowItem[];
}

export const ProfileGroup: React.FC<ProfileGroupProps> = ({ title, rows }) => {
  const { colors } = useTheme();

  if (rows.length === 0) return null;

  return (
    <View style={styles.section}>
      {title ? (
        <Text style={[styles.sectionTitle, { color: colors.textSecondary }]}>{title}</Text>
      ) : null}
      <Card variant="outlined" padding="none" style={styles.card}>
        {rows.map((row, idx) => (
          <TouchableOpacity
            key={row.key}
            onPress={row.onPress}
            activeOpacity={0.75}
            accessibilityRole="button"
            style={[
              styles.row,
              row.selected ? { backgroundColor: colors.primarySoft } : null,
              idx < rows.length - 1
                ? { borderBottomWidth: 1, borderBottomColor: colors.divider }
                : null,
            ]}
          >
            <View style={[styles.iconTile, { backgroundColor: colors.primarySoft }]}>
              <Icon name={row.icon} size={18} color={colors.primary} />
            </View>
            <View style={styles.textCol}>
              <Text style={[styles.title, { color: colors.textPrimary }]} numberOfLines={1}>
                {row.title}
              </Text>
              {row.subtitle ? (
                <Text style={[styles.subtitle, { color: colors.textSecondary }]} numberOfLines={1}>
                  {row.subtitle}
                </Text>
              ) : null}
            </View>
            <Icon name="chevronRight" size={18} color={colors.textMuted} />
          </TouchableOpacity>
        ))}
      </Card>
    </View>
  );
};

const styles = StyleSheet.create({
  section: {
    gap: Spacing.xs,
  },
  sectionTitle: {
    ...Typography.label,
    paddingHorizontal: Spacing.xs,
  },
  card: {
    borderRadius: Radii.lg,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm + 2,
    gap: Spacing.md,
  },
  iconTile: {
    width: 36,
    height: 36,
    borderRadius: Radii.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textCol: {
    flex: 1,
    gap: 2,
  },
  title: {
    ...Typography.label,
  },
  subtitle: {
    ...Typography.caption,
  },
});
