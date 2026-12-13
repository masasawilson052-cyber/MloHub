import React, { useState, useMemo } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Banner, BannerVariant } from './Banner';
import { Icon } from './Icon';
import { useThemedStyles } from '../../hooks/useThemedStyles';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { ThemeColors } from '../../theme/palettes';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Typography } from '../../theme/typography';

export interface PrioritizedBannerItem {
  id: string;
  priority: number; // Higher number = more urgent (e.g. 100 = offline, 80 = platform pause, 50 = announcement, 20 = promo)
  variant: BannerVariant;
  title?: string;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
  dismissible?: boolean;
  onDismiss?: () => void;
}

export interface BannerHostProps {
  banners: PrioritizedBannerItem[];
}

/**
 * Single priority-aware banner surface: shows ONLY the single highest-priority
 * banner by default; any remaining banners collapse into an expandable "N more" toggle.
 */
export const BannerHost: React.FC<BannerHostProps> = ({ banners }) => {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const styles = useThemedStyles(createStyles);
  const [expanded, setExpanded] = useState(false);

  const sorted = useMemo(
    () => [...banners].sort((a, b) => b.priority - a.priority),
    [banners]
  );

  if (sorted.length === 0) return null;

  const top = sorted[0];
  const rest = sorted.slice(1);

  return (
    <View style={styles.container}>
      <Banner
        variant={top.variant}
        title={top.title}
        message={top.message}
        actionText={top.actionLabel}
        onActionPress={top.onAction}
      />

      {rest.length > 0 && (
        <View style={styles.overflowWrap}>
          <TouchableOpacity
            style={styles.moreBtn}
            onPress={() => setExpanded((prev) => !prev)}
            accessibilityRole="button"
            accessibilityLabel={
              expanded
                ? t('bannerShowLess')
                : t('bannerMoreCount').replace('{count}', String(rest.length))
            }
          >
            <Text style={styles.moreText}>
              {expanded
                ? t('bannerShowLess')
                : t('bannerMoreCount').replace('{count}', String(rest.length))}
            </Text>
            <Icon
              name={expanded ? 'chevronUp' : 'chevronDown'}
              size={14}
              color={colors.primary}
            />
          </TouchableOpacity>

          {expanded && (
            <View style={styles.restList}>
              {rest.map((item) => (
                <Banner
                  key={item.id}
                  variant={item.variant}
                  title={item.title}
                  message={item.message}
                  actionText={item.actionLabel}
                  onActionPress={item.onAction}
                />
              ))}
            </View>
          )}
        </View>
      )}
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    container: {
      gap: Spacing.xs,
    },
    overflowWrap: {
      gap: Spacing.xs,
    },
    moreBtn: {
      alignSelf: 'flex-end',
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.xs,
      paddingHorizontal: Spacing.sm,
      paddingVertical: Spacing.xs,
      borderRadius: Radii.full,
      backgroundColor: colors.primarySoft,
    },
    moreText: {
      ...Typography.caption,
      fontWeight: '700',
      color: colors.primary,
    },
    restList: {
      gap: Spacing.xs,
    },
  });
