import { useEffect, useState } from 'react';
import { Keyboard, Platform, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { DESKTOP_MIN_WIDTH } from '../../constants/layout';
import { useOptionalTabBarAccessory } from './TabBarAccessoryContext';
import { computeTabBarInset } from './tabBarMath';

export { computeTabBarInset };

export function useTabBarKeyboardOpen(): boolean {
  const [keyboardOpen, setKeyboardOpen] = useState(false);

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const showSub = Keyboard.addListener(showEvent, () => setKeyboardOpen(true));
    const hideSub = Keyboard.addListener(hideEvent, () => setKeyboardOpen(false));
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  return keyboardOpen;
}

export function useTabBarInset(): number {
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const accessoryCtx = useOptionalTabBarAccessory();
  const keyboardOpen = useTabBarKeyboardOpen();

  return computeTabBarInset({
    isDesktop: width >= DESKTOP_MIN_WIDTH,
    keyboardOpen,
    bottomInset: insets.bottom,
    accessoryHeight: accessoryCtx?.accessoryHeight ?? 0,
    tabBarHidden: accessoryCtx?.tabBarHidden ?? false,
  });
}
