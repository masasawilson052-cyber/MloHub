import React, { useEffect, useState } from 'react';
import { AccessibilityInfo, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { Spacing } from '../../theme/spacing';
import { ZIndex } from '../../theme/zIndex';
import { InAppBanner } from './InAppBanner';
import {
  InAppBannerEvent,
  dismissInAppBanner,
  subscribeInAppBanner,
} from './inAppBannerStore';

export const InAppBannerHost: React.FC = () => {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [banner, setBanner] = useState<InAppBannerEvent | null>(null);

  useEffect(() => {
    return subscribeInAppBanner((next) => {
      setBanner(next);
      if (next) {
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
        AccessibilityInfo.announceForAccessibility?.(`${next.title}. ${next.restaurantName}`);
      }
    });
  }, []);

  useEffect(() => {
    if (!banner) return;
    const timer = setTimeout(() => {
      dismissInAppBanner();
    }, 4000);
    return () => clearTimeout(timer);
  }, [banner?.id]);

  if (!banner) return null;

  return (
    <View
      pointerEvents="box-none"
      style={[styles.host, { top: Math.max(insets.top, Spacing.sm) + 4 }]}
    >
      <View style={styles.inner}>
        <InAppBanner
          event={banner}
          onPress={(num) => {
            dismissInAppBanner();
            router.push(`/o/${encodeURIComponent(num)}` as any);
          }}
          onDismiss={dismissInAppBanner}
        />
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  host: {
    position: 'absolute',
    left: Spacing.md,
    right: Spacing.md,
    zIndex: ZIndex.toast,
    alignItems: 'center',
  },
  inner: {
    width: '100%',
    maxWidth: 520,
  },
});
