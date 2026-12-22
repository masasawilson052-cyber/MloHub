import React, { useMemo } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { ThemeColors } from '../../theme/palettes';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Typography } from '../../theme/typography';
import { Button } from '../ui';

export interface NameStepProps {
  fullName: string;
  onChangeName: (_txt: string) => void;
  onContinue: () => void;
  isSaving: boolean;
}

export const NameStep: React.FC<NameStepProps> = ({
  fullName,
  onChangeName,
  onContinue,
  isSaving,
}) => {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const styles = useMemo(() => createStyles(colors), [colors]);

  return (
    <View style={styles.wrap}>
      <Text style={styles.title}>{t('authNameTitle')}</Text>
      <TextInput
        style={styles.input}
        value={fullName}
        onChangeText={onChangeName}
        placeholder={t('authNamePlaceholder')}
        placeholderTextColor={colors.inputPlaceholder}
        autoFocus
      />
      <Text style={styles.helper}>{t('authNameHelper')}</Text>
      <View style={styles.btnWrap}>
        <Button
          title={t('authNameContinue')}
          onPress={onContinue}
          loading={isSaving}
          disabled={fullName.trim().length < 2 || isSaving}
          variant="primary"
          fullWidth
        />
      </View>
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    wrap: { width: '100%' },
    title: { ...Typography.heading2, color: colors.textPrimary, marginBottom: Spacing.md },
    input: {
      ...Typography.bodyLarge,
      color: colors.textPrimary,
      backgroundColor: colors.inputBackground,
      borderWidth: 1.5,
      borderColor: colors.inputBorder,
      borderRadius: Radii.md,
      height: 52,
      paddingHorizontal: Spacing.md,
    },
    helper: { ...Typography.caption, color: colors.textSecondary, marginTop: Spacing.xs },
    btnWrap: { marginTop: Spacing.lg },
  });
