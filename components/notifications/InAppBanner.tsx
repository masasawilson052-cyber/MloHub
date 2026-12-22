import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { Bike, ChevronRight, UtensilsCrossed } from 'lucide-react-native';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { Radii } from '../../theme/radius';
import { Shadows } from '../../theme/shadows';
import { Spacing } from '../../theme/spacing';
import { Typography } from '../../theme/typography';
import { ThemeColors } from '../../theme/palettes';
import { InAppBannerEvent } from './inAppBannerStore';

export interface InAppBannerProps {
  event: InAppBannerEvent;
  onPress: (_orderNumber: string) => void;
  onDismiss: () => void;
}

export const InAppBanner: React.FC<InAppBannerProps> = ({
  event,
  onPress,
  onDismiss,
}) => {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const styles = React.useMemo(() => createStyles(colors), [colors]);

  const swipeUp = Gesture.Pan()
    .runOnJS(true)
    .onEnd((e) => {
      if (e.translationY < -20) {
        onDismiss();
      }
    });

  const isOnWay = event.stage === 'OUT_FOR_DELIVERY';

  return (
    <GestureDetector gesture={swipeUp}>
      <TouchableOpacity
        style={styles.card}
        onPress={() => onPress(event.orderNumber)}
        activeOpacity={0.9}
        accessibilityRole="button"
        accessibilityLabel={`${event.title} ${event.restaurantName}`}
      >
        <View style={styles.iconCircle}>
          {isOnWay ? (
            <Bike size={18} color={colors.primary} />
          ) : (
            <UtensilsCrossed size={18} color={colors.primary} />
          )}
        </View>

        <View style={styles.body}>
          <Text style={styles.title} numberOfLines={1}>
            {event.title}
          </Text>
          <Text style={styles.sub} numberOfLines={1}>
            {t('notifBannerTapToTrack').replace('{restaurant}', event.restaurantName)}
          </Text>
        </View>

        <ChevronRight size={18} color={colors.textSecondary} />
      </TouchableOpacity>
    </GestureDetector>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    card: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.sm,
      backgroundColor: colors.card,
      borderWidth: 1,
      borderColor: colors.primary,
      borderRadius: Radii.xl,
      paddingHorizontal: Spacing.md,
      paddingVertical: Spacing.sm,
      ...Shadows.floating,
    },
    iconCircle: {
      width: 34,
      height: 34,
      borderRadius: 17,
      backgroundColor: colors.primarySoft,
      alignItems: 'center',
      justifyContent: 'center',
    },
    body: {
      flex: 1,
      gap: 2,
    },
    title: {
      ...Typography.bodySmall,
      fontWeight: '800',
      color: colors.textPrimary,
    },
    sub: {
      ...Typography.caption,
      color: colors.textSecondary,
    },
  });
