import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { ThemeColors } from '../../theme/palettes';
import { Spacing } from '../../theme/spacing';
import { Typography } from '../../theme/typography';
import { BottomSheet, Button } from '../ui';

export interface ClearCartConfirmSheetProps {
  visible: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export const ClearCartConfirmSheet: React.FC<ClearCartConfirmSheetProps> = ({
  visible,
  onConfirm,
  onCancel,
}) => {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const styles = useMemo(() => createStyles(colors), [colors]);

  return (
    <BottomSheet
      visible={visible}
      onClose={onCancel}
      title={t('cartClearTitle')}
      maxHeightRatio={0.45}
    >
      <Text style={styles.body}>{t('cartClearBody')}</Text>
      <View style={styles.actions}>
        <Button title={t('cartClearConfirm')} onPress={onConfirm} variant="primary" fullWidth />
        <Button title={t('cartClearCancel')} onPress={onCancel} variant="secondary" fullWidth />
      </View>
    </BottomSheet>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    body: { ...Typography.body, color: colors.textSecondary, marginBottom: Spacing.lg },
    actions: { gap: Spacing.sm, paddingBottom: Spacing.sm },
  });
