import React from 'react';
import {
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { Radii } from '../../theme/radius';
import { Spacing } from '../../theme/spacing';
import { Typography } from '../../theme/typography';
import { Icon } from '../ui/Icon';

export interface SearchBarProps {
  value: string;
  onChangeText: (_text: string) => void;
  onSubmit: () => void;
  onFocus?: () => void;
  onClear?: () => void;
  onCancel?: () => void;
  showCancel?: boolean;
  autoFocus?: boolean;
  placeholder?: string;
  editable?: boolean;
  onPressContainer?: () => void;
}

export const SearchBar: React.FC<SearchBarProps> = ({
  value,
  onChangeText,
  onSubmit,
  onFocus,
  onClear,
  onCancel,
  showCancel = false,
  autoFocus = false,
  placeholder,
  editable = true,
  onPressContainer,
}) => {
  const { colors } = useTheme();
  const { t } = useLanguage();

  const content = (
    <View style={styles.row}>
      <View
        style={[
          styles.inputBox,
          {
            backgroundColor: colors.surfaceMuted,
            borderColor: colors.border,
          },
        ]}
      >
        <Icon name="search" size={18} color={colors.textSecondary} />
        <TextInput
          style={[
            styles.input,
            { color: colors.textPrimary },
            Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : null,
          ]}
          value={value}
          onChangeText={onChangeText}
          onSubmitEditing={onSubmit}
          onFocus={onFocus}
          placeholder={placeholder || t('searchInputPlaceholder')}
          placeholderTextColor={colors.textMuted}
          returnKeyType="search"
          autoFocus={autoFocus}
          editable={editable}
          pointerEvents={editable ? 'auto' : 'none'}
          accessibilityLabel={placeholder || t('searchInputPlaceholder')}
        />
        {value.length > 0 && editable ? (
          <TouchableOpacity
            onPress={() => {
              onChangeText('');
              onClear?.();
            }}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            accessibilityRole="button"
            accessibilityLabel={t('searchClearButton')}
            style={styles.clearBtn}
          >
            <Icon name="close" size={16} color={colors.textSecondary} />
          </TouchableOpacity>
        ) : null}
      </View>

      {showCancel && onCancel ? (
        <TouchableOpacity
          onPress={onCancel}
          style={styles.cancelBtn}
          accessibilityRole="button"
          accessibilityLabel={t('searchCancelButton')}
        >
          <Text style={[styles.cancelText, { color: colors.primary }]}>{t('searchCancelButton')}</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );

  if (!editable && onPressContainer) {
    return (
      <Pressable onPress={onPressContainer} accessibilityRole="button">
        {content}
      </Pressable>
    );
  }

  return content;
};

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  inputBox: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: Radii.pill,
    borderWidth: 1,
    paddingHorizontal: Spacing.md,
    minHeight: 44,
    gap: Spacing.sm,
  },
  input: {
    flex: 1,
    ...Typography.body,
    paddingVertical: Platform.OS === 'ios' ? 10 : 8,
  },
  clearBtn: {
    padding: 4,
  },
  cancelBtn: {
    paddingHorizontal: Spacing.xs,
    paddingVertical: Spacing.sm,
  },
  cancelText: {
    ...Typography.label,
  },
});
