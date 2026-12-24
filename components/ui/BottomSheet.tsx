import React from 'react';
import {
  Animated,
  Modal as RNModal,
  Platform,
  Pressable,
  ScrollView,
  StyleProp,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
  ViewStyle,
} from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { DESKTOP_MIN_WIDTH } from '../../constants/layout';
import { useTheme } from '../../context/ThemeContext';
import { useDialogKeyboard } from '../../hooks/useDialogKeyboard';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { useThemedStyles } from '../../hooks/useThemedStyles';
import { ThemeColors } from '../../theme/palettes';
import { Radii } from '../../theme/radius';
import { Shadows } from '../../theme/shadows';
import { Spacing } from '../../theme/spacing';
import { Typography } from '../../theme/typography';
import { Icon } from './Icon';
import { SheetBackdrop } from './SheetBackdrop';
import { SheetDialogWeb } from './SheetDialog.web';
import { useSheetGesture } from './useSheetGesture';

export interface BottomSheetProps {
  visible: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  maxHeightRatio?: number;
  showHandle?: boolean;
  snapPoints?: number[];
  initialSnap?: number;
  onSnapChange?: (index: number) => void;
}

export const BottomSheet: React.FC<BottomSheetProps> = ({
  visible,
  onClose,
  title,
  subtitle,
  children,
  footer,
  style,
  maxHeightRatio = 0.85,
  showHandle = true,
  snapPoints,
  initialSnap = 0,
  onSnapChange,
}) => {
  const { height, width } = useWindowDimensions();
  const isDesktopWeb = Platform.OS === 'web' && width >= DESKTOP_MIN_WIDTH;
  const effectiveWindowHeight = height > 0 ? height : 800;
  const maxHeight = effectiveWindowHeight * maxHeightRatio;
  const [measuredHeight, setMeasuredHeight] = React.useState(0);
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const reducedMotion = useReducedMotion();

  useDialogKeyboard({ visible, onClose });

  const { translateY, handleDragUpdate, handleDragEnd } = useSheetGesture({
    visible,
    onClose,
    maxHeight,
    measuredHeight,
    snapPoints,
    initialSnap,
    onSnapChange,
  });

  if (isDesktopWeb) {
    return (
      <SheetDialogWeb
        visible={visible}
        onClose={onClose}
        title={title}
        subtitle={subtitle}
        footer={footer}
        style={style}
        maxHeight={maxHeight}
      >
        {children}
      </SheetDialogWeb>
    );
  }

  const panGesture = Gesture.Pan()
    .runOnJS(true)
    .onUpdate((e) => {
      handleDragUpdate(e.translationY);
    })
    .onEnd((e) => {
      handleDragEnd(e.translationY, e.velocityY);
    });

  return (
    <RNModal
      visible={visible}
      transparent
      animationType={reducedMotion || Platform.OS === 'web' ? 'none' : 'slide'}
      onRequestClose={onClose}
    >
      <SheetBackdrop onPress={onClose} style={styles.mobileBackdrop}>
        <Pressable onPress={(e) => e.stopPropagation()} style={styles.sheetPressable}>
          <GestureDetector gesture={panGesture}>
            <Animated.View
              onLayout={(e) => {
                const h = e.nativeEvent.layout.height;
                if (h > 0 && h !== measuredHeight) setMeasuredHeight(h);
              }}
              style={[
                styles.sheetContainer,
                {
                  backgroundColor: colors.surfaceRaised,
                  borderColor: colors.borderStrong,
                  maxHeight,
                  transform: [{ translateY }],
                },
                style,
              ]}
            >
              {showHandle ? (
                <View style={styles.handleContainer}>
                  <View style={[styles.handle, { backgroundColor: colors.borderStrong }]} />
                </View>
              ) : null}

              {title ? (
                <View style={[styles.header, { borderBottomColor: colors.divider }]}>
                  <View style={styles.headerTitles}>
                    <Text style={[styles.title, { color: colors.textPrimary }]}>{title}</Text>
                    {subtitle ? (
                      <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
                        {subtitle}
                      </Text>
                    ) : null}
                  </View>
                  <TouchableOpacity
                    onPress={onClose}
                    style={[styles.closeBtn, { backgroundColor: colors.surfaceInteractive }]}
                    hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
                    accessible
                    accessibilityRole="button"
                    accessibilityLabel="Close bottom sheet"
                  >
                    <Icon name="close" size={20} color={colors.textPrimary} />
                  </TouchableOpacity>
                </View>
              ) : null}

              <ScrollView
                style={styles.body}
                contentContainerStyle={styles.bodyContent}
                showsVerticalScrollIndicator={false}
              >
                {children}
              </ScrollView>

              {footer ? (
                <View style={[styles.footer, { borderTopColor: colors.divider }]}>{footer}</View>
              ) : null}
            </Animated.View>
          </GestureDetector>
        </Pressable>
      </SheetBackdrop>
    </RNModal>
  );
};

const createStyles = (_colors: ThemeColors) =>
  StyleSheet.create({
    mobileBackdrop: {
      justifyContent: 'flex-end',
    },
    sheetPressable: {
      width: '100%',
    },
    sheetContainer: {
      width: '100%',
      borderTopLeftRadius: Radii.xxl,
      borderTopRightRadius: Radii.xxl,
      paddingBottom: Platform.OS === 'ios' ? 24 : Spacing.md,
      overflow: 'hidden',
      ...Shadows.modal,
    },
    handleContainer: {
      alignItems: 'center',
      paddingVertical: Spacing.xs + 2,
    },
    handle: {
      width: 40,
      height: 4,
      borderRadius: 2,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: Spacing.xl,
      paddingTop: Spacing.sm,
      paddingBottom: Spacing.sm,
      borderBottomWidth: 1,
    },
    headerTitles: {
      flex: 1,
      paddingRight: Spacing.md,
    },
    title: {
      ...Typography.heading2,
    },
    subtitle: {
      ...Typography.bodySmall,
      marginTop: 2,
    },
    closeBtn: {
      padding: Spacing.xxs,
      borderRadius: Radii.full,
    },
    body: {
      flexGrow: 0,
    },
    bodyContent: {
      paddingHorizontal: Spacing.xl,
      paddingVertical: Spacing.md,
    },
    footer: {
      paddingHorizontal: Spacing.xl,
      paddingTop: Spacing.sm,
      paddingBottom: Spacing.md,
      borderTopWidth: 1,
    },
  });
