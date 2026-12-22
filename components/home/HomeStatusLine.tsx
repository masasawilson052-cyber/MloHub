import React, { useMemo } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { Banner } from '../ui';
import { ThemeColors } from '../../theme/palettes';
import { Spacing } from '../../theme/spacing';
import { Typography } from '../../theme/typography';

export interface HomeStatusLineProps {
  isRevalidating: boolean;
  isOffline: boolean;
  hasSavedData: boolean;
  cachedAtMs: number | null;
}

function formatEatTimeFromMs(ms: number | null): string {
  const target = ms ? new Date(ms) : new Date();
  const eat = new Date(target.getTime() + 3 * 60 * 60 * 1000);
  const hh = String(eat.getUTCHours()).padStart(2, '0');
  const mm = String(eat.getUTCMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export const HomeStatusLine: React.FC<HomeStatusLineProps> = ({
  isRevalidating,
  isOffline,
  hasSavedData,
  cachedAtMs,
}) => {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const styles = useMemo(() => createStyles(colors), [colors]);

  if (isOffline && hasSavedData) {
    const timeStr = formatEatTimeFromMs(cachedAtMs);
    return (
      <View style={styles.offlineWrap}>
        <Banner
          variant="warning"
          icon="cloud-offline-outline"
          message={t('homeOfflineBanner').replace('{time}', timeStr)}
        />
      </View>
    );
  }

  if (isRevalidating && hasSavedData) {
    const timeStr = formatEatTimeFromMs(cachedAtMs);
    return (
      <View style={styles.updatingWrap}>
        <Text style={styles.updatingText}>
          {cachedAtMs != null ? t('updatingSaved', { time: timeStr }) : t('homeUpdating')}
        </Text>
      </View>
    );
  }

  return null;
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    offlineWrap: {
      paddingHorizontal: Spacing.md,
      marginTop: Spacing.xs,
    },
    updatingWrap: {
      paddingHorizontal: Spacing.md,
      paddingTop: Spacing.xs,
    },
    updatingText: {
      ...Typography.caption,
      color: colors.textMuted,
      fontWeight: '600',
    },
  });
