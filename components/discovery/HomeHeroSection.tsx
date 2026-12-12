import React, { useMemo } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { HeroSearchBar } from './HeroSearchBar';
import { CategoryGrid } from './CategoryGrid';
import { SegmentedControl, Chip } from '../ui';
import { DiscoveryServiceMode } from '../../types/discoveryFeed';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { ThemeColors } from '../../theme/palettes';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Typography } from '../../theme/typography';

export interface HomeHeroSectionProps {
  service: DiscoveryServiceMode;
  onChangeService: (next: DiscoveryServiceMode) => void;
  searchQuery: string;
  onChangeSearch: (next: string) => void;
  onSubmitSearch: () => void;
  onSelectSuggestion: (text: string) => void;
  onQuickFilter: (params: Record<string, string | undefined>) => void;
  onOpenLocation: () => void;
  areaName?: string;
  latitude?: number;
  longitude?: number;
}

export const HomeHeroSection: React.FC<HomeHeroSectionProps> = ({
  service,
  onChangeService,
  searchQuery,
  onChangeSearch,
  onSubmitSearch,
  onSelectSuggestion,
  onQuickFilter,
  onOpenLocation,
  areaName,
  latitude,
  longitude,
}) => {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const serviceOptions = useMemo(
    () => [
      { value: 'DELIVERY' as const, label: t('discoveryServiceDelivery') },
      { value: 'PICKUP' as const, label: t('discoveryServicePickup') },
    ],
    [t]
  );

  return (
    <View style={styles.heroSection}>
      <Text style={styles.eyebrow}>{t('discoveryEyebrow')}</Text>
      <Text style={styles.heroHeading}>{t('discoveryHeroTitle')}</Text>
      <Text style={styles.heroSub}>
        {areaName
          ? t('discoveryHeroSubWithArea').replace('{area}', areaName)
          : t('discoveryHeroSubDefault')}
      </Text>

      {!areaName ? (
        <TouchableOpacity
          style={styles.locationPrompt}
          onPress={onOpenLocation}
          activeOpacity={0.85}
          accessibilityRole="button"
        >
          <Ionicons name="location-outline" size={16} color={colors.primary} />
          <Text style={styles.locationPromptText}>{t('discoveryNoLocationPrompt')}</Text>
          <Ionicons name="chevron-forward" size={16} color={colors.primary} />
        </TouchableOpacity>
      ) : null}

      <SegmentedControl
        options={serviceOptions}
        selectedValue={service}
        onValueChange={onChangeService}
        style={styles.serviceSwitch}
      />

      <View style={styles.searchWrap}>
        <HeroSearchBar
          value={searchQuery}
          onChangeText={onChangeSearch}
          onSubmit={onSubmitSearch}
          latitude={latitude}
          longitude={longitude}
          placeholder={t('discoverySearchPlaceholder')}
          onSelectSuggestion={(sug) => onSelectSuggestion(sug.text)}
        />
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.quickChipsRow}
      >
        <Chip
          label={t('discoveryFilterOpenNow')}
          icon={<Ionicons name="time-outline" size={14} color={colors.textPrimary} />}
          onPress={() => onQuickFilter({ openNow: 'true' })}
        />
        <Chip
          label={t('discoveryFilterVerifiedKitchen')}
          icon={<Ionicons name="shield-checkmark-outline" size={14} color={colors.success} />}
          onPress={() => onQuickFilter({ verifiedKitchen: 'true' })}
        />
        <Chip
          label={t('discoveryFilterUnder10k')}
          icon={<Ionicons name="pricetag-outline" size={14} color={colors.primary} />}
          onPress={() => onQuickFilter({ budget: '10000' })}
        />
        <Chip
          label={t('discoveryFilterWithin3km')}
          icon={<Ionicons name="navigate-outline" size={14} color={colors.textPrimary} />}
          onPress={() => onQuickFilter({ dist: '3' })}
        />
      </ScrollView>

      <CategoryGrid />
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    heroSection: {
      marginBottom: Spacing.lg,
      gap: Spacing.sm,
    },
    eyebrow: {
      ...Typography.labelSmall,
      color: colors.primary,
      letterSpacing: 0.8,
    },
    heroHeading: {
      ...Typography.heading1,
      color: colors.textPrimary,
    },
    heroSub: {
      ...Typography.bodyMedium,
      color: colors.textSecondary,
    },
    locationPrompt: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.xs,
      paddingVertical: Spacing.sm,
      paddingHorizontal: Spacing.md,
      borderRadius: Radii.md,
      backgroundColor: colors.primarySoft,
      borderWidth: 1,
      borderColor: colors.primary,
    },
    locationPromptText: {
      ...Typography.labelLarge,
      color: colors.primary,
      flex: 1,
    },
    serviceSwitch: {
      marginTop: Spacing.xs,
    },
    searchWrap: {
      zIndex: 20,
      marginTop: Spacing.xs,
    },
    quickChipsRow: {
      flexDirection: 'row',
      gap: Spacing.xs + 2,
      paddingVertical: Spacing.xs,
    },
  });
