import React, { useEffect, useState } from 'react';
import { Platform, StyleSheet, useWindowDimensions, View } from 'react-native';
import type { Tabs } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { DESKTOP_MIN_WIDTH } from '../../constants/layout';
import { useTheme } from '../../context/ThemeContext';
import { useActiveOrders } from '../../hooks/useActiveOrders';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { BrandTokens, DarkTokens } from '../../theme/tokens';
import { Radii } from '../../theme/radius';
import { Shadows } from '../../theme/shadows';
import { Spacing } from '../../theme/spacing';
import { ZIndex } from '../../theme/zIndex';
import { useOptionalTabBarAccessory } from './TabBarAccessoryContext';
import { TabBarItem } from './TabBarItem';
import {
  buildFloatingTabItems,
  FLOATING_TAB_BAR_ACCESSORY_GAP,
  FLOATING_TAB_BAR_HEIGHT,
} from './tabBarMath';
import { useTabBarKeyboardOpen } from './useTabBarInset';

export type FloatingTabBarProps = Parameters<
  NonNullable<React.ComponentProps<typeof Tabs>['tabBar']>
>[0];

export const FloatingTabBar: React.FC<FloatingTabBarProps> = ({
  state,
  descriptors,
  navigation,
}) => {
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const { colors, isDark } = useTheme();
  const reducedMotion = useReducedMotion();
  const keyboardOpen = useTabBarKeyboardOpen();
  const accessoryCtx = useOptionalTabBarAccessory();
  const { activeOrders } = useActiveOrders();

  const isDesktop = width >= DESKTOP_MIN_WIDTH;
  const isHidden = isDesktop || Boolean(accessoryCtx?.tabBarHidden);

  const focusedRoute = state.routes[state.index];
  const items = buildFloatingTabItems(
    state.routes,
    focusedRoute?.key ?? '',
    descriptors as any,
    activeOrders.length
  );
  const activeIdx = Math.max(
    0,
    items.findIndex((item) => item.focused)
  );

  const [barWidth, setBarWidth] = useState(0);
  const pillTranslateX = useSharedValue(0);
  const containerTranslateY = useSharedValue(0);

  const slotWidth = barWidth > 8 && items.length > 0 ? (barWidth - 8) / items.length : 0;

  useEffect(() => {
    if (slotWidth <= 0) return;
    const targetX = activeIdx * slotWidth;
    if (reducedMotion) {
      pillTranslateX.value = targetX;
    } else {
      pillTranslateX.value = withSpring(targetX, {
        damping: 20,
        stiffness: 220,
        mass: 0.7,
      });
    }
  }, [activeIdx, slotWidth, reducedMotion, pillTranslateX]);

  useEffect(() => {
    const targetY = keyboardOpen ? 180 : 0;
    containerTranslateY.value = reducedMotion
      ? targetY
      : withTiming(targetY, { duration: 180 });
  }, [keyboardOpen, reducedMotion, containerTranslateY]);

  const animatedPillStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: pillTranslateX.value }],
  }));

  const animatedContainerStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: containerTranslateY.value }],
  }));

  if (isHidden || items.length === 0) {
    return null;
  }

  const bottomOffset = Math.max(insets.bottom, 12) + 12;
  const pillBg = isDark ? DarkTokens.raised2 : 'rgba(255, 251, 245, 0.96)';
  const pillBorder = isDark ? DarkTokens.line : colors.border;
  const activePillBg = isDark ? DarkTokens.orangeTint : BrandTokens.orangeTint;

  const handleSelect = (idx: number) => {
    const item = items[idx];
    if (!item) return;

    const event = navigation.emit({
      type: 'tabPress',
      target: item.key,
      canPreventDefault: true,
    });

    if (!item.focused && !event.defaultPrevented) {
      if (Platform.OS !== 'web') {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      }
      navigation.navigate(item.name);
    }
  };

  return (
    <Animated.View
      pointerEvents={keyboardOpen ? 'none' : 'box-none'}
      style={[
        styles.outer,
        { paddingBottom: bottomOffset },
        animatedContainerStyle,
      ]}
    >
      <LinearGradient
        pointerEvents="none"
        colors={['transparent', colors.appBackground]}
        style={styles.fadeGradient}
      />

      {accessoryCtx?.accessory ? (
        <View style={styles.accessorySlot}>{accessoryCtx.accessory}</View>
      ) : null}

      <View
        onLayout={(e) => setBarWidth(e.nativeEvent.layout.width)}
        accessibilityRole="tablist"
        style={[
          styles.bar,
          {
            backgroundColor: pillBg,
            borderColor: pillBorder,
          },
          Platform.OS === 'android' ? styles.androidShadow : Shadows.floating,
        ]}
      >
        {slotWidth > 0 ? (
          <Animated.View
            pointerEvents="none"
            style={[
              styles.activePill,
              {
                width: slotWidth,
                backgroundColor: activePillBg,
              },
              animatedPillStyle,
            ]}
          />
        ) : null}

        {items.map((item, idx) => (
          <TabBarItem
            key={item.key}
            name={item.name}
            title={item.title}
            focused={item.focused}
            showOrdersDot={item.showOrdersDot}
            activeOrderCount={item.activeOrderCount}
            onPress={() => handleSelect(idx)}
            onKeyDown={(e: any) => {
              if (e.key === 'ArrowRight') {
                e.preventDefault();
                handleSelect((idx + 1) % items.length);
              } else if (e.key === 'ArrowLeft') {
                e.preventDefault();
                handleSelect((idx - 1 + items.length) % items.length);
              } else if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                handleSelect(idx);
              }
            }}
          />
        ))}
      </View>
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  outer: {
    position: 'absolute',
    left: Spacing.md,
    right: Spacing.md,
    bottom: 0,
    zIndex: ZIndex.bottomNav,
    alignItems: 'center',
  },
  fadeGradient: {
    position: 'absolute',
    left: -Spacing.md,
    right: -Spacing.md,
    bottom: 0,
    height: 44 + FLOATING_TAB_BAR_HEIGHT,
  },
  accessorySlot: {
    width: '100%',
    maxWidth: 480,
    marginBottom: FLOATING_TAB_BAR_ACCESSORY_GAP,
  },
  bar: {
    width: '100%',
    maxWidth: 480,
    height: FLOATING_TAB_BAR_HEIGHT,
    borderRadius: Radii.full,
    borderWidth: 1,
    padding: 4,
    flexDirection: 'row',
    alignItems: 'center',
    position: 'relative',
  },
  activePill: {
    position: 'absolute',
    left: 4,
    top: 4,
    bottom: 4,
    borderRadius: Radii.full,
    zIndex: 1,
  },
  androidShadow: {
    elevation: 8,
  },
});
