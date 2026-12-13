import React, { useMemo } from 'react';
import { View, Text, StyleSheet, Linking } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { RestaurantPageData } from '../../types/restaurantPage';
import { directionsUrl } from '../../utils/directions';
import { Card, Button } from '../ui';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { ThemeColors } from '../../theme/palettes';
import { Spacing } from '../../theme/spacing';
import { Typography } from '../../theme/typography';

export interface RestaurantLocationCardProps {
  page: RestaurantPageData;
}

export const RestaurantLocationCard: React.FC<RestaurantLocationCardProps> = ({ page }) => {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const addressLine =
    page.branch?.address ||
    page.restaurant?.address ||
    page.branch?.areaLabel ||
    page.restaurant?.areaLabel ||
    '';

  if (!addressLine) return null;

  const handleDirections = () => {
    const target = {
      name: page.restaurant?.name || '',
      address: page.branch?.address || page.restaurant?.address || undefined,
      neighborhood: page.branch?.areaLabel || page.restaurant?.areaLabel || undefined,
      lat: page.branch?.latitude ?? page.restaurant?.latitude ?? undefined,
      lng: page.branch?.longitude ?? page.restaurant?.longitude ?? undefined,
    };
    void Linking.openURL(directionsUrl(target)).catch(() => undefined);
  };

  return (
    <Card variant="outlined" padding="md" style={styles.card}>
      <View style={styles.row}>
        <View style={styles.leftCol}>
          <Text style={styles.title}>{t('restPageLocationTitle')}</Text>
          <View style={styles.addressRow}>
            <Ionicons name="location-outline" size={16} color={colors.primary} />
            <Text style={styles.address} numberOfLines={2}>
              {addressLine}
            </Text>
          </View>
        </View>

        <Button
          title={t('restPageDirections')}
          variant="secondary"
          size="sm"
          onPress={handleDirections}
        />
      </View>
    </Card>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    card: {
      marginHorizontal: Spacing.md,
      marginTop: Spacing.lg,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: Spacing.md,
    },
    leftCol: {
      flex: 1,
      gap: Spacing.xs,
    },
    title: {
      ...Typography.heading3,
      color: colors.textPrimary,
    },
    addressRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.xs,
    },
    address: {
      ...Typography.bodySmall,
      color: colors.textSecondary,
      flex: 1,
    },
  });
