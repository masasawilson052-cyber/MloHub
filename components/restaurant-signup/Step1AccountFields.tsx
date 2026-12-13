import { Typography } from '../../theme/typography';
import React, { useState } from 'react';
import { View, Text, TextInput, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ThemeColors } from '../../theme/palettes';
import { SignupStyles } from './signupStyles';

interface Props {
  ownerEmail: string;
  password: string;
  confirmPassword: string;
  errors: Record<string, string>;
  t: (key: any) => string;
  colors: ThemeColors;
  styles: SignupStyles;
  onChangeEmail: (val: string) => void;
  onChangePassword: (val: string) => void;
  onChangeConfirmPassword: (val: string) => void;
}

export function getPasswordChecks(password: string) {
  return {
    len: password.length >= 10,
    cases: /[A-Z]/.test(password) && /[a-z]/.test(password),
    num: /[0-9]/.test(password),
    sym: /[^A-Za-z0-9]/.test(password),
  };
}

export const Step1AccountFields: React.FC<Props> = ({
  ownerEmail,
  password,
  confirmPassword,
  errors,
  t,
  colors,
  styles,
  onChangeEmail,
  onChangePassword,
  onChangeConfirmPassword,
}) => {
  const [showPassword, setShowPassword] = useState(false);
  const pwdChecks = getPasswordChecks(password);

  return (
    <View style={{ gap: 12 }}>
      <View>
        <Text style={styles.bannerTitle}>{t('signupAccountDetailsTitle')}</Text>
        <Text style={styles.helperText}>{t('signupAccountDetailsSub')}</Text>
      </View>

      <View style={styles.fieldGroup}>
        <Text style={styles.label}>{t('signupEmailLabel')}</Text>
        <TextInput
          style={[styles.input, errors.ownerEmail && styles.inputError]}
          value={ownerEmail}
          onChangeText={onChangeEmail}
          autoCapitalize="none"
          keyboardType="email-address"
          placeholder={t('signupEmailPlaceholder')}
          placeholderTextColor={colors.textMuted}
        />
        {!!errors.ownerEmail && <Text style={styles.errorText}>{errors.ownerEmail}</Text>}
      </View>

      <View style={styles.fieldGroup}>
        <Text style={styles.label}>{t('signupPasswordLabel')}</Text>
        <View style={{ position: 'relative' }}>
          <TextInput
            style={[styles.input, { paddingRight: 44 }, errors.password && styles.inputError]}
            value={password}
            onChangeText={onChangePassword}
            secureTextEntry={!showPassword}
            placeholder={t('signupPasswordPlaceholder')}
            placeholderTextColor={colors.textMuted}
          />
          <TouchableOpacity accessibilityLabel="Action"
            style={{ position: 'absolute', right: 12, top: 12 }}
            onPress={() => setShowPassword((s) => !s)}
          >
            <Ionicons
              name={showPassword ? 'eye-off-outline' : 'eye-outline'}
              size={22}
              color={colors.textMuted}
            />
          </TouchableOpacity>
        </View>
        <View style={styles.chipGrid}>
          {[
            { ok: pwdChecks.len, label: t('signupPwdRuleLength') },
            { ok: pwdChecks.cases, label: t('signupPwdRuleCase') },
            { ok: pwdChecks.num, label: t('signupPwdRuleNumber') },
            { ok: pwdChecks.sym, label: t('signupPwdRuleSymbol') },
          ].map((r) => (
            <Text
              key={r.label}
              style={{ fontSize: Typography.caption.fontSize, color: r.ok ? colors.success : colors.textMuted, fontWeight: '600' }}
            >
              {r.ok ? '✓' : '•'} {r.label}
            </Text>
          ))}
        </View>
        {!!errors.password && <Text style={styles.errorText}>{errors.password}</Text>}
      </View>

      <View style={styles.fieldGroup}>
        <Text style={styles.label}>{t('signupConfirmPasswordLabel')}</Text>
        <TextInput
          style={[styles.input, errors.confirmPassword && styles.inputError]}
          value={confirmPassword}
          onChangeText={onChangeConfirmPassword}
          secureTextEntry={!showPassword}
          placeholder={t('signupConfirmPasswordPlaceholder')}
          placeholderTextColor={colors.textMuted}
        />
        {!!errors.confirmPassword && <Text style={styles.errorText}>{errors.confirmPassword}</Text>}
      </View>
    </View>
  );
};
