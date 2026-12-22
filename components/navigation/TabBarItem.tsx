import React from 'react';
import { Platform, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { BrandTokens, DarkTokens, LightTokens } from '../../theme/tokens';
import { Radii } from '../../theme/radius';
import { Spacing } from '../../theme/spacing';
import { Typography } from '../../theme/typography';
import { Icon, IconName } from '../ui/Icon';
import type { PrimaryCustomerTab } from './tabBarMath';

export interface TabBarItemProps {
  name: PrimaryCustomerTab;
  title: string;
  focused: boolean;
  showOrdersDot: boolean;
  activeOrderCount: number;
  onPress: () => void;
  onKeyDown?: (_e: any) => void;
}

const TAB_ICONS: Record<PrimaryCustomerTab, IconName> = {
  index: 'home',
  explore: 'search',
  orders: 'orders',
  profile: 'user',
};

export const TabBarItem: React.FC<TabBarItemProps> = ({
  name,
  title,
  focused,
  showOrdersDot,
  activeOrderCount,
  onPress,
  onKeyDown,
}) => {
  const { colors, isDark } = useTheme();
  const { t } = useLanguage();
  const { width } = useWindowDimensions();
  const isVeryNarrow = width <= 330;

  const activeColor = isDark ? DarkTokens.primary : BrandTokens.orange700;
  const iconColor = focused ? activeColor : colors.textMuted;
  const ringBg = isDark ? DarkTokens.raised2 : LightTokens.card;

  const a11yLabel =
    name === 'orders' && activeOrderCount > 0
      ? t('tabOrdersActiveA11y').replace('{count}', String(activeOrderCount))
      : title;

  const webKeyProps = Platform.OS === 'web' && onKeyDown ? ({ onKeyDown } as any) : {};

  return (
    <Pressable
      onPress={onPress}
      style={styles.slot}
      accessible
      accessibilityRole="tab"
      accessibilityState={{ selected: focused }}
      accessibilityLabel={a11yLabel}
      {...webKeyProps}
    >
      <View style={styles.iconWrap}>
        <Icon name={TAB_ICONS[name]} size={24} color={iconColor} active={focused} />
        {showOrdersDot ? (
          <View
            style={[
              styles.ordersDot,
              { backgroundColor: BrandTokens.orange500, borderColor: ringBg },
            ]}
          />
        ) : null}
      </View>
      <Text
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.85}
        style={[
          styles.label,
          isVeryNarrow ? styles.labelNarrow : null,
          { color: iconColor },
        ]}
      >
        {title}
      </Text>
    </Pressable>
  );
};

const styles = StyleSheet.create({
  slot: {
    flex: 1,
    minWidth: 48,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: Spacing.xs,
    borderRadius: Radii.full,
    zIndex: 2,
  },
  iconWrap: {
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
  },
  ordersDot: {
    position: 'absolute',
    top: -2,
    right: -5,
    width: 10,
    height: 10,
    borderRadius: 5,
    borderWidth: 2,
  },
  label: {
    ...Typography.caption,
    fontWeight: '800',
    marginTop: 2,
  },
  labelNarrow: {
    fontSize: (Typography.caption.fontSize ?? 11) - 1,
  },
});
