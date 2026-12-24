import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { useToast } from '../../context/ToastContext';
import { LaunchZoneItem, WaitlistsRepository } from '../../repositories/waitlists.repository';
import { Radii } from '../../theme/radius';
import { Spacing } from '../../theme/spacing';
import { Typography } from '../../theme/typography';
import { Card } from '../ui/Card';
import { Icon } from '../ui/Icon';

export interface AreaNotServedCardProps {
  areaName: string;
  openZones: LaunchZoneItem[];
  latitude?: number | null;
  longitude?: number | null;
  onChooseAnotherAddress: () => void;
  onSelectOpenZone: (_zone: LaunchZoneItem) => void;
  onBrowseAnyway: () => void;
}

export function useLaunchZones(): LaunchZoneItem[] {
  const [zones, setZones] = useState<LaunchZoneItem[]>([]);
  useEffect(() => {
    WaitlistsRepository.listLaunchZones().then(setZones).catch(() => {});
  }, []);
  return zones;
}

export const AreaNotServedCard: React.FC<AreaNotServedCardProps> = ({
  areaName,
  openZones,
  latitude,
  longitude,
  onChooseAnotherAddress,
  onSelectOpenZone,
  onBrowseAnyway,
}) => {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const { isAuthenticated } = useAuth();
  const { showToast } = useToast();
  const router = useRouter();

  const [joinedZoneId, setJoinedZoneId] = useState<string | null>(null);
  const [joined, setJoined] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!isAuthenticated) {
      setJoined(false);
      setJoinedZoneId(null);
      return;
    }
    WaitlistsRepository.listMyZoneWaitlists()
      .then((list) => {
        const hit = list.find(
          (item) => item.areaName.trim().toLowerCase() === areaName.trim().toLowerCase()
        );
        if (hit) {
          setJoined(true);
          setJoinedZoneId(hit.zoneId);
        } else {
          setJoined(false);
          setJoinedZoneId(null);
        }
      })
      .catch(() => {});
  }, [isAuthenticated, areaName]);

  const handleJoin = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await WaitlistsRepository.joinZoneWaitlist({
        areaName,
        latitude,
        longitude,
      });
      if (res.needsSignIn) {
        router.push('/auth/phone?returnTo=/(tabs)' as any);
        return;
      }
      setJoined(true);
      setJoinedZoneId(res.zoneId);
    } catch (err: any) {
      showToast({ message: err?.message || t('discoveryLoadError'), type: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const handleCancel = async () => {
    if (!joinedZoneId) {
      setJoined(false);
      return;
    }
    setBusy(true);
    try {
      await WaitlistsRepository.cancelZoneWaitlist(joinedZoneId);
      setJoined(false);
      setJoinedZoneId(null);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card variant="outlined" padding="lg" style={styles.card}>
      <View style={[styles.iconCircle, { backgroundColor: colors.primarySoft }]}>
        <Icon name="pin" size={24} color={colors.primary} />
      </View>

      <Text style={[styles.title, { color: colors.textPrimary }]}>
        {t('waitlistAreaTitle', { area: areaName })}
      </Text>
      <Text style={[styles.body, { color: colors.textSecondary }]}>
        {t('waitlistAreaBody', { count: Math.max(1, openZones.length), area: areaName })}
      </Text>

      {joined ? (
        <View style={[styles.joinedBox, { backgroundColor: colors.successSoft }]}>
          <Icon name="check" size={16} color={colors.success} />
          <Text style={[styles.joinedText, { color: colors.success }]}>
            {t('waitlistAreaJoinedState')}
          </Text>
          <TouchableOpacity onPress={() => void handleCancel()} accessibilityRole="button">
            <Text style={[styles.cancelLink, { color: colors.textSecondary }]}>
              {t('waitlistAreaCancelLink')}
            </Text>
          </TouchableOpacity>
        </View>
      ) : (
        <TouchableOpacity
          onPress={() => void handleJoin()}
          disabled={busy}
          style={[styles.primaryBtn, { backgroundColor: colors.primary, opacity: busy ? 0.6 : 1 }]}
          accessibilityRole="button"
        >
          <Text style={[styles.primaryText, { color: colors.textInverse }]}>
            {t('waitlistAreaJoinCta')}
          </Text>
        </TouchableOpacity>
      )}

      <TouchableOpacity
        onPress={onChooseAnotherAddress}
        style={[styles.secondaryBtn, { borderColor: colors.border }]}
        accessibilityRole="button"
      >
        <Text style={[styles.secondaryText, { color: colors.textPrimary }]}>
          {t('waitlistAreaChooseAnother')}
        </Text>
      </TouchableOpacity>

      {openZones.length > 0 ? (
        <View style={styles.zonesWrap}>
          <Text style={[styles.zonesLabel, { color: colors.textMuted }]}>
            {t('waitlistAreaWeDeliverIn')}
          </Text>
          <View style={styles.chipsRow}>
            {openZones.map((zone) => (
              <TouchableOpacity
                key={zone.id}
                onPress={() => onSelectOpenZone(zone)}
                style={[
                  styles.zoneChip,
                  { backgroundColor: colors.surfaceMuted, borderColor: colors.border },
                ]}
                accessibilityRole="button"
              >
                <Text style={[styles.zoneChipText, { color: colors.textPrimary }]}>
                  {zone.zoneName}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
      ) : null}

      <TouchableOpacity onPress={onBrowseAnyway} accessibilityRole="button">
        <Text style={[styles.browseLink, { color: colors.primary }]}>
          {t('waitlistAreaBrowseAnyway')}
        </Text>
      </TouchableOpacity>
    </Card>
  );
};

const styles = StyleSheet.create({
  card: {
    borderRadius: Radii.lg,
    alignItems: 'center',
    gap: Spacing.md,
  },
  iconCircle: {
    width: 48,
    height: 48,
    borderRadius: Radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    ...Typography.heading,
    textAlign: 'center',
  },
  body: {
    ...Typography.body,
    textAlign: 'center',
  },
  primaryBtn: {
    width: '100%',
    borderRadius: Radii.md,
    paddingVertical: Spacing.md,
    alignItems: 'center',
  },
  primaryText: {
    ...Typography.label,
  },
  joinedBox: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.sm,
    borderRadius: Radii.md,
    paddingVertical: Spacing.md,
  },
  joinedText: {
    ...Typography.label,
  },
  cancelLink: {
    ...Typography.caption,
    textDecorationLine: 'underline',
  },
  secondaryBtn: {
    width: '100%',
    borderRadius: Radii.md,
    borderWidth: 1,
    paddingVertical: Spacing.sm,
    alignItems: 'center',
  },
  secondaryText: {
    ...Typography.label,
  },
  zonesWrap: {
    width: '100%',
    alignItems: 'center',
    gap: Spacing.xs,
  },
  zonesLabel: {
    ...Typography.caption,
  },
  chipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: Spacing.xs,
  },
  zoneChip: {
    borderRadius: Radii.pill,
    borderWidth: 1,
    paddingHorizontal: Spacing.md,
    paddingVertical: 6,
  },
  zoneChipText: {
    ...Typography.caption,
  },
  browseLink: {
    ...Typography.label,
    textDecorationLine: 'underline',
  },
});
