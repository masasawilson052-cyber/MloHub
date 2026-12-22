import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import {
  RestaurantOpenAlertEntry,
  WaitlistsRepository,
  ZoneWaitlistEntry,
} from '../../repositories/waitlists.repository';
import { Radii } from '../../theme/radius';
import { Spacing } from '../../theme/spacing';
import { Typography } from '../../theme/typography';
import { Card } from '../ui/Card';
import { Icon } from '../ui/Icon';

export const WaitingForList: React.FC = () => {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const { isAuthenticated } = useAuth();
  const [zones, setZones] = useState<ZoneWaitlistEntry[]>([]);
  const [restaurants, setRestaurants] = useState<RestaurantOpenAlertEntry[]>([]);

  const load = useCallback(async () => {
    if (!isAuthenticated) {
      setZones([]);
      setRestaurants([]);
      return;
    }
    try {
      const [z, r] = await Promise.all([
        WaitlistsRepository.listMyZoneWaitlists(),
        WaitlistsRepository.listMyRestaurantOpenAlerts(),
      ]);
      setZones(z);
      setRestaurants(r);
    } catch {
      // ignore
    }
  }, [isAuthenticated]);

  useEffect(() => {
    void load();
  }, [load]);

  if (zones.length === 0 && restaurants.length === 0) {
    return null;
  }

  const removeZone = async (entry: ZoneWaitlistEntry) => {
    setZones((prev) => prev.filter((item) => item.id !== entry.id));
    if (entry.zoneId) {
      await WaitlistsRepository.cancelZoneWaitlist(entry.zoneId).catch(() => {});
    }
  };

  const removeRestaurant = async (entry: RestaurantOpenAlertEntry) => {
    setRestaurants((prev) => prev.filter((item) => item.id !== entry.id));
    await WaitlistsRepository.cancelRestaurantOpenAlert(entry.branchId).catch(() => {});
  };

  return (
    <View style={styles.section}>
      <Text style={[styles.title, { color: colors.textSecondary }]}>
        {t('waitlistWaitingForTitle')}
      </Text>
      <Card variant="outlined" padding="none" style={styles.card}>
        {zones.map((z) => (
          <View key={z.id} style={[styles.row, { borderBottomColor: colors.divider }]}>
            <Icon name="pin" size={16} color={colors.primary} />
            <View style={styles.textCol}>
              <Text style={[styles.rowTitle, { color: colors.textPrimary }]}>{z.areaName}</Text>
              <Text style={[styles.rowSub, { color: colors.textSecondary }]}>
                {t('waitlistWaitingZoneSubtitle')}
              </Text>
            </View>
            <TouchableOpacity
              onPress={() => void removeZone(z)}
              accessibilityRole="button"
              accessibilityLabel={t('waitlistRemoveAlertA11y')}
            >
              <Icon name="close" size={16} color={colors.textMuted} />
            </TouchableOpacity>
          </View>
        ))}

        {restaurants.map((r) => (
          <View key={r.id} style={[styles.row, { borderBottomColor: colors.divider }]}>
            <Icon name="bell" size={16} color={colors.primary} />
            <View style={styles.textCol}>
              <Text style={[styles.rowTitle, { color: colors.textPrimary }]}>{r.restaurantName}</Text>
              <Text style={[styles.rowSub, { color: colors.textSecondary }]}>
                {t('waitlistWaitingRestaurantSubtitle')}
              </Text>
            </View>
            <TouchableOpacity
              onPress={() => void removeRestaurant(r)}
              accessibilityRole="button"
              accessibilityLabel={t('waitlistRemoveAlertA11y')}
            >
              <Icon name="close" size={16} color={colors.textMuted} />
            </TouchableOpacity>
          </View>
        ))}
      </Card>
    </View>
  );
};

const styles = StyleSheet.create({
  section: {
    gap: Spacing.xs,
  },
  title: {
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
    gap: Spacing.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    borderBottomWidth: 1,
  },
  textCol: {
    flex: 1,
    gap: 2,
  },
  rowTitle: {
    ...Typography.label,
  },
  rowSub: {
    ...Typography.caption,
  },
});
