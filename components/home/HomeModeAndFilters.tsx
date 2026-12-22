import React, { useMemo } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, useWindowDimensions } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { Chip } from '../ui';
import { DESKTOP_MIN_WIDTH } from '../../constants/layout';
import { DiscoveryServiceMode } from '../../types/discoveryFeed';
import { ThemeColors } from '../../theme/palettes';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Typography } from '../../theme/typography';

export interface HomeModeAndFiltersProps {
  service: DiscoveryServiceMode;
  onChangeService: (_next: DiscoveryServiceMode) => void;
  hasOfferOnly: boolean;
  onToggleOffer: () => void;
  under10kOnly: boolean;
  onToggleUnder10k: () => void;
  under30MinOnly: boolean;
  onToggleUnder30Min: () => void;
  rating45Only: boolean;
  onToggleRating45: () => void;
}

export const HomeModeAndFilters: React.FC<HomeModeAndFiltersProps> = ({
  service,
  onChangeService,
  hasOfferOnly,
  onToggleOffer,
  under10kOnly,
  onToggleUnder10k,
  under30MinOnly,
  onToggleUnder30Min,
  rating45Only,
  onToggleRating45,
}) => {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const { width } = useWindowDimensions();
  const isDesktop = width >= DESKTOP_MIN_WIDTH;
  const styles = useMemo(() => createStyles(colors), [colors]);

  return (
    <View style={styles.stickyWrap}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.row}
      >
        <View style={styles.segmented}>
          <TouchableOpacity
            style={[styles.segBtn, service === 'DELIVERY' && styles.segBtnActive]}
            onPress={() => onChangeService('DELIVERY')}
            accessibilityRole="button"
            accessibilityState={{ selected: service === 'DELIVERY' }}
          >
            <Text style={[styles.segText, service === 'DELIVERY' && styles.segTextActive]}>
              {t('discoveryServiceDelivery')}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.segBtn, service === 'PICKUP' && styles.segBtnActive]}
            onPress={() => onChangeService('PICKUP')}
            accessibilityRole="button"
            accessibilityState={{ selected: service === 'PICKUP' }}
          >
            <Text style={[styles.segText, service === 'PICKUP' && styles.segTextActive]}>
              {t('discoveryServicePickup')}
            </Text>
          </TouchableOpacity>
        </View>

        <Chip label={t('homeFilterOffers')} selected={hasOfferOnly} onPress={onToggleOffer} />
        <Chip
          label={t('discoveryFilterUnder10k')}
          selected={under10kOnly}
          onPress={onToggleUnder10k}
        />

        {isDesktop ? (
          <>
            <Chip
              label={t('homeFilterUnder30Min')}
              selected={under30MinOnly}
              onPress={onToggleUnder30Min}
            />
            <Chip
              label={t('homeFilterRating45')}
              selected={rating45Only}
              onPress={onToggleRating45}
            />
          </>
        ) : null}
      </ScrollView>
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    stickyWrap: {
      backgroundColor: colors.appBackground,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border,
      paddingVertical: Spacing.xs,
    },
    row: {
      paddingHorizontal: Spacing.md,
      alignItems: 'center',
      gap: Spacing.xs,
    },
    segmented: {
      flexDirection: 'row',
      backgroundColor: colors.surfaceMuted,
      borderRadius: Radii.full,
      padding: 3,
      borderWidth: 1,
      borderColor: colors.border,
    },
    segBtn: {
      paddingHorizontal: Spacing.sm + 4,
      paddingVertical: 6,
      borderRadius: Radii.full,
    },
    segBtnActive: {
      backgroundColor: colors.textPrimary,
    },
    segText: {
      ...Typography.label,
      color: colors.textSecondary,
      fontWeight: '700',
    },
    segTextActive: {
      color: colors.card,
    },
  });
