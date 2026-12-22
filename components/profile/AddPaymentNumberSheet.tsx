import React, { useState } from 'react';
import { StyleSheet, Switch, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { MobileMoneyDbMethod } from '../../repositories/paymentNumbers.repository';
import { Radii } from '../../theme/radius';
import { Spacing } from '../../theme/spacing';
import { Typography } from '../../theme/typography';
import { BottomSheet } from '../ui/BottomSheet';
import { formatPaymentMethodName, normalizeTzMsisdn } from './profileHelpers';

const METHODS: MobileMoneyDbMethod[] = ['M_PESA', 'AIRTEL_MONEY', 'MIXX_BY_YAS', 'HALOPESA'];

export interface AddPaymentNumberSheetProps {
  visible: boolean;
  onClose: () => void;
  onSave: (_method: MobileMoneyDbMethod, _msisdn: string, _makeDefault: boolean) => Promise<void>;
  saving?: boolean;
}

export const AddPaymentNumberSheet: React.FC<AddPaymentNumberSheetProps> = ({
  visible,
  onClose,
  onSave,
  saving = false,
}) => {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const [method, setMethod] = useState<MobileMoneyDbMethod>('M_PESA');
  const [phoneInput, setPhoneInput] = useState('');
  const [makeDefault, setMakeDefault] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSave = async () => {
    const normalized = normalizeTzMsisdn(phoneInput);
    if (!normalized) {
      setErrorMsg(t('profilePaymentInvalidPhone'));
      return;
    }
    setErrorMsg(null);
    await onSave(method, normalized, makeDefault);
    setPhoneInput('');
  };

  return (
    <BottomSheet visible={visible} onClose={onClose} title={t('profilePaymentSheetTitle')}>
      <View style={styles.body}>
        <Text style={[styles.label, { color: colors.textSecondary }]}>
          {t('profilePaymentMethodLabel')}
        </Text>
        <View style={styles.methodGrid}>
          {METHODS.map((m) => {
            const active = method === m;
            return (
              <TouchableOpacity
                key={m}
                onPress={() => setMethod(m)}
                style={[
                  styles.methodTile,
                  {
                    backgroundColor: active ? colors.primarySoft : colors.surfaceMuted,
                    borderColor: active ? colors.primary : colors.border,
                  },
                ]}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
              >
                <Text
                  style={[
                    styles.methodText,
                    { color: active ? colors.primary : colors.textPrimary },
                  ]}
                >
                  {formatPaymentMethodName(m)}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <Text style={[styles.label, { color: colors.textSecondary }]}>
          {t('profilePaymentPhoneLabel')}
        </Text>
        <TextInput
          value={phoneInput}
          onChangeText={setPhoneInput}
          placeholder="+255 7XX XXX XXX"
          placeholderTextColor={colors.inputPlaceholder}
          keyboardType="phone-pad"
          style={[
            styles.input,
            {
              backgroundColor: colors.inputBackground,
              borderColor: colors.inputBorder,
              color: colors.textPrimary,
            },
          ]}
        />

        <View style={styles.switchRow}>
          <Text style={[styles.switchLabel, { color: colors.textPrimary }]}>
            {t('profilePaymentMakeDefaultCheck')}
          </Text>
          <Switch value={makeDefault} onValueChange={setMakeDefault} />
        </View>

        {errorMsg ? <Text style={[styles.error, { color: colors.error }]}>{errorMsg}</Text> : null}

        <TouchableOpacity
          onPress={() => void handleSave()}
          disabled={saving}
          style={[
            styles.saveBtn,
            { backgroundColor: colors.primary, opacity: saving ? 0.6 : 1 },
          ]}
          accessibilityRole="button"
        >
          <Text style={[styles.saveText, { color: colors.textInverse }]}>
            {t('profilePaymentSaveBtn')}
          </Text>
        </TouchableOpacity>
      </View>
    </BottomSheet>
  );
};

const styles = StyleSheet.create({
  body: {
    gap: Spacing.md,
  },
  label: {
    ...Typography.label,
  },
  methodGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.xs,
  },
  methodTile: {
    width: '48%',
    borderRadius: Radii.md,
    borderWidth: 1,
    paddingVertical: Spacing.sm,
    alignItems: 'center',
  },
  methodText: {
    ...Typography.label,
  },
  input: {
    ...Typography.body,
    borderRadius: Radii.md,
    borderWidth: 1,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  switchLabel: {
    ...Typography.body,
  },
  error: {
    ...Typography.caption,
  },
  saveBtn: {
    borderRadius: Radii.md,
    paddingVertical: Spacing.md,
    alignItems: 'center',
  },
  saveText: {
    ...Typography.label,
  },
});
