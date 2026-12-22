import React from 'react';
import {
  Modal as RNModal,
  Pressable,
  ScrollView,
  StyleProp,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  ViewStyle,
} from 'react-native';
import { useLanguage } from '../../context/LanguageContext';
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

export interface SheetDialogProps {
  visible: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  maxHeight: number;
}

export const SheetDialogWeb: React.FC<SheetDialogProps> = ({
  visible,
  onClose,
  title,
  subtitle,
  children,
  footer,
  style,
  maxHeight,
}) => {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const styles = useThemedStyles(createStyles);
  const reducedMotion = useReducedMotion();
  useDialogKeyboard({ visible, onClose });

  return (
    <RNModal
      visible={visible}
      transparent
      animationType={reducedMotion ? 'none' : 'fade'}
      onRequestClose={onClose}
    >
      <SheetBackdrop onPress={onClose} style={styles.desktopBackdrop}>
        <Pressable
          onPress={(e) => e.stopPropagation()}
          style={[
            styles.desktopContainer,
            {
              backgroundColor: colors.surfaceRaised,
              borderColor: colors.borderStrong,
              maxHeight,
            },
            style,
          ]}
        >
          {title ? (
            <View style={[styles.header, { borderBottomColor: colors.divider }]}>
              <View style={styles.headerTitles}>
                <Text style={[styles.title, { color: colors.textPrimary }]}>{title}</Text>
                {subtitle ? (
                  <Text style={[styles.subtitle, { color: colors.textSecondary }]}>{subtitle}</Text>
                ) : null}
              </View>
              <TouchableOpacity
                onPress={onClose}
                style={[styles.closeBtn, { backgroundColor: colors.surfaceInteractive }]}
                hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
                accessible
                accessibilityRole="button"
                accessibilityLabel={t('commonClose')}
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
        </Pressable>
      </SheetBackdrop>
    </RNModal>
  );
};

const createStyles = (_colors: ThemeColors) =>
  StyleSheet.create({
    desktopBackdrop: {
      alignItems: 'center',
      justifyContent: 'center',
      padding: Spacing.xl,
    },
    desktopContainer: {
      width: '100%',
      maxWidth: 580,
      borderRadius: Radii.xl,
      borderWidth: 1,
      overflow: 'hidden',
      ...Shadows.modal,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: Spacing.xl,
      paddingTop: Spacing.md,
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
