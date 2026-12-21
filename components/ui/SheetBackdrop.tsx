import React from 'react';
import { Pressable, StyleProp, StyleSheet, ViewStyle } from 'react-native';
import { useTheme } from '../../context/ThemeContext';

export interface SheetBackdropProps {
  onPress: () => void;
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
}

export const SheetBackdrop: React.FC<SheetBackdropProps> = ({ onPress, style, children }) => {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      style={[styles.backdrop, { backgroundColor: colors.modalBackdrop }, style]}
    >
      {children}
    </Pressable>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
  },
});
