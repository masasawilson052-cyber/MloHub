import React, { useMemo } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { HeroSearchBar } from './HeroSearchBar';
import { SegmentedControl } from '../ui';
import { DiscoveryServiceMode } from '../../types/discoveryFeed';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { ThemeColors } from '../../theme/palettes';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Typography } from '../../theme/typography';

export interface HomeSearchAndModeBarProps {
  service: DiscoveryServiceMode;
  onChangeService: (next: DiscoveryServiceMode) => void;
  searchQuery: string;
  onChangeSearch: (next: string) => void;
  onSubmitSearch: () => void;
  onSelectSuggestion: (text: string) => void;
  onOpenLocation: () => void;
  areaName?: string;
  latitude?: number;
  longitude?: number;
}

export const HomeSearchAndModeBar: React.FC<HomeSearchAndModeBarProps> = ({
  service,
  onChangeService,
  searchQuery,
  onChangeSearch,
  onSubmitSearch,
  onSelectSuggestion,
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
    <View style={styles.container}>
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

      <SegmentedControl
        options={serviceOptions}
        selectedValue={service}
        onValueChange={onChangeService}
      />
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    container: {
      gap: Spacing.sm,
      marginBottom: Spacing.xs,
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
    searchWrap: {
      zIndex: 20,
    },
  });
