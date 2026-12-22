import React, { useMemo, useState } from 'react';
import { StyleSheet, Switch, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { ThemeColors } from '../../theme/palettes';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Typography } from '../../theme/typography';
import { Button } from '../ui';

export interface CartExtrasSectionProps {
  wantsUtensils: boolean;
  onChangeWantsUtensils: (_val: boolean) => void;
  appliedPromoCode: string | null;
  promoError: string | null;
  onApplyPromo: (_code: string | null) => void;
  onClearPromoError: () => void;
}

export const CartExtrasSection: React.FC<CartExtrasSectionProps> = ({
  wantsUtensils,
  onChangeWantsUtensils,
  appliedPromoCode,
  promoError,
  onApplyPromo,
  onClearPromoError,
}) => {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [promoOpen, setPromoOpen] = useState(Boolean(appliedPromoCode));
  const [promoInput, setPromoInput] = useState(appliedPromoCode || '');

  return (
    <>
      <View style={styles.utensilsRow}>
        <View style={styles.utensilsTextWrap}>
          <Text style={styles.utensilsTitle}>{t('cartUtensilsTitle')}</Text>
          <Text style={styles.utensilsSub}>{t('cartUtensilsSubtitle')}</Text>
        </View>
        <Switch
          value={wantsUtensils}
          onValueChange={onChangeWantsUtensils}
          accessibilityLabel={t('cartUtensilsTitle')}
        />
      </View>

      <View style={styles.promoBox}>
        {!promoOpen ? (
          <TouchableOpacity onPress={() => setPromoOpen(true)} accessibilityRole="button">
            <Text style={styles.promoToggle}>{t('cartAddPromoToggle')}</Text>
          </TouchableOpacity>
        ) : (
          <View>
            <View style={styles.promoInputRow}>
              <TextInput
                style={styles.promoInput}
                value={promoInput}
                onChangeText={(txt) => {
                  setPromoInput(txt);
                  onClearPromoError();
                }}
                placeholder={t('cartPromoPlaceholder')}
                placeholderTextColor={colors.inputPlaceholder}
                autoCapitalize="characters"
              />
              <Button
                title={appliedPromoCode ? t('cartPromoRemove') : t('cartPromoApply')}
                onPress={() => {
                  if (appliedPromoCode) {
                    onApplyPromo(null);
                    setPromoInput('');
                    onClearPromoError();
                  } else {
                    onApplyPromo(promoInput.trim() || null);
                  }
                }}
                variant="secondary"
              />
            </View>
            {promoError ? <Text style={styles.promoErr}>{promoError}</Text> : null}
          </View>
        )}
      </View>
    </>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    utensilsRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginTop: Spacing.lg,
      padding: Spacing.md,
      backgroundColor: colors.card,
      borderRadius: Radii.lg,
      borderWidth: 1,
      borderColor: colors.border,
      gap: Spacing.md,
    },
    utensilsTextWrap: { flex: 1 },
    utensilsTitle: { ...Typography.bodySemiBold, color: colors.textPrimary },
    utensilsSub: { ...Typography.caption, color: colors.textSecondary, marginTop: 2 },
    promoBox: { marginTop: Spacing.md },
    promoToggle: { ...Typography.labelLarge, color: colors.primary, paddingVertical: Spacing.xs },
    promoInputRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
    promoInput: {
      flex: 1,
      ...Typography.body,
      color: colors.textPrimary,
      backgroundColor: colors.inputBackground,
      borderWidth: 1,
      borderColor: colors.inputBorder,
      borderRadius: Radii.md,
      paddingHorizontal: Spacing.sm,
      height: 44,
    },
    promoErr: { ...Typography.caption, color: colors.danger, marginTop: 4 },
  });
