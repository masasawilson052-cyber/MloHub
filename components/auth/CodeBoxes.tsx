import React, { useEffect, useMemo, useRef } from 'react';
import { Animated, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { ThemeColors } from '../../theme/palettes';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Typography } from '../../theme/typography';

export interface CodeBoxesProps {
  value: string;
  onChangeText: (_text: string) => void;
  hasError?: boolean;
  disabled?: boolean;
}

export const CodeBoxes: React.FC<CodeBoxesProps> = ({
  value,
  onChangeText,
  hasError = false,
  disabled = false,
}) => {
  const { colors } = useTheme();
  const reducedMotion = useReducedMotion();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const inputRef = useRef<TextInput>(null);
  const shakeX = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!hasError) return;
    inputRef.current?.focus();
    if (reducedMotion) return;
    Animated.sequence([
      Animated.timing(shakeX, { toValue: -8, duration: 50, useNativeDriver: true }),
      Animated.timing(shakeX, { toValue: 8, duration: 50, useNativeDriver: true }),
      Animated.timing(shakeX, { toValue: -5, duration: 40, useNativeDriver: true }),
      Animated.timing(shakeX, { toValue: 0, duration: 40, useNativeDriver: true }),
    ]).start();
  }, [hasError, reducedMotion, shakeX]);

  const activeIdx = Math.min(value.length, 5);

  return (
    <Pressable onPress={() => inputRef.current?.focus()}>
      <Animated.View style={[styles.row, { transform: [{ translateX: shakeX }] }]}>
        {[0, 1, 2, 3, 4, 5].map((idx) => {
          const digit = value[idx] || '';
          const isActive = !hasError && idx === activeIdx;
          return (
            <View
              key={idx}
              style={[
                styles.box,
                isActive && styles.boxActive,
                hasError && styles.boxError,
              ]}
            >
              <Text style={styles.digit}>{digit}</Text>
            </View>
          );
        })}
      </Animated.View>

      <TextInput
        ref={inputRef}
        value={value}
        onChangeText={onChangeText}
        maxLength={6}
        keyboardType="number-pad"
        autoComplete="sms-otp"
        textContentType="oneTimeCode"
        editable={!disabled}
        autoFocus
        style={styles.hiddenInput}
        accessibilityLabel="6-digit verification code"
      />
    </Pressable>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    row: { flexDirection: 'row', justifyContent: 'space-between', gap: Spacing.xs },
    box: {
      flex: 1,
      height: 56,
      borderRadius: Radii.md,
      borderWidth: 1.5,
      borderColor: colors.borderStrong,
      backgroundColor: colors.inputBackground,
      alignItems: 'center',
      justifyContent: 'center',
    },
    boxActive: { borderColor: colors.primary, borderWidth: 2 },
    boxError: { borderColor: colors.danger, borderWidth: 2 },
    digit: { ...Typography.heading2, color: colors.textPrimary, fontVariant: ['tabular-nums'] },
    hiddenInput: { position: 'absolute', opacity: 0, width: 1, height: 1 },
  });
