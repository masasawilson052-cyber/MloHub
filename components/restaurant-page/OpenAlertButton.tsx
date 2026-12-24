import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { useToast } from '../../context/ToastContext';
import { WaitlistsRepository } from '../../repositories/waitlists.repository';
import { Radii } from '../../theme/radius';
import { Spacing } from '../../theme/spacing';
import { Typography } from '../../theme/typography';
import { Icon } from '../ui/Icon';
import { shouldShowOpenAlertButton } from '../waitlists/waitlistLogic';

export interface OpenAlertButtonProps {
  branchId: string;
  restaurantName: string;
  isOpenNow: boolean;
  nextOpenAt?: string | null;
}

export const OpenAlertButton: React.FC<OpenAlertButtonProps> = ({
  branchId,
  restaurantName,
  isOpenNow,
  nextOpenAt,
}) => {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const { isAuthenticated } = useAuth();
  const { showToast } = useToast();
  const router = useRouter();

  const [subscribed, setSubscribed] = useState(false);
  const [busy, setBusy] = useState(false);

  const { showButton, opensInMinutes } = shouldShowOpenAlertButton(isOpenNow, nextOpenAt);

  useEffect(() => {
    if (!isAuthenticated || !showButton) {
      setSubscribed(false);
      return;
    }
    WaitlistsRepository.listMyRestaurantOpenAlerts()
      .then((alerts) => {
        setSubscribed(alerts.some((a) => a.branchId === branchId));
      })
      .catch(() => {});
  }, [isAuthenticated, showButton, branchId]);

  if (isOpenNow) return null;

  if (!showButton && opensInMinutes != null) {
    return (
      <Text style={[styles.soonText, { color: colors.warning }]}>
        {t('waitlistOpenAlertSoon', { minutes: opensInMinutes })}
      </Text>
    );
  }

  const handleToggle = async () => {
    if (!isAuthenticated) {
      router.push('/auth/phone' as any);
      return;
    }
    if (busy) return;
    setBusy(true);
    try {
      if (subscribed) {
        await WaitlistsRepository.cancelRestaurantOpenAlert(branchId);
        setSubscribed(false);
      } else {
        await WaitlistsRepository.createRestaurantOpenAlert(branchId);
        setSubscribed(true);
        showToast({
          message: t('waitlistOpenAlertToast', { name: restaurantName }),
          type: 'success',
          actionText: t('waitlistOpenAlertUndo'),
          onAction: () => {
            void WaitlistsRepository.cancelRestaurantOpenAlert(branchId).then(() =>
              setSubscribed(false)
            );
          },
        });
      }
    } catch (err: any) {
      showToast({ message: err?.message || t('discoveryLoadError'), type: 'error' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.wrap}>
      <TouchableOpacity
        onPress={() => void handleToggle()}
        disabled={busy}
        style={[
          styles.btn,
          {
            backgroundColor: subscribed ? colors.successSoft : colors.primarySoft,
            borderColor: subscribed ? colors.success : colors.primary,
            opacity: busy ? 0.6 : 1,
          },
        ]}
        accessibilityRole="button"
      >
        <Icon
          name={subscribed ? 'check' : 'bell'}
          size={14}
          color={subscribed ? colors.success : colors.primary}
        />
        <Text
          style={[
            styles.btnText,
            { color: subscribed ? colors.success : colors.primary },
          ]}
        >
          {subscribed ? t('waitlistOpenAlertDone') : t('waitlistOpenAlertBtn')}
        </Text>
      </TouchableOpacity>
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  btn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderRadius: Radii.pill,
    borderWidth: 1,
    paddingHorizontal: Spacing.md,
    paddingVertical: 6,
  },
  btnText: {
    ...Typography.caption,
  },
  soonText: {
    ...Typography.caption,
  },
});
