import { Typography } from '../../../theme/typography';
import React, { useState } from 'react';
import { View, Text, TouchableOpacity, TextInput, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Radii } from '../../../constants/theme';
import { ThemeColors } from '../../../theme/palettes';
import { PayoutDestinationType } from '../../../types/domain';
import { supabase } from '../../../lib/supabase';
import { normalizeTanzaniaPhone } from '../../../services/RestaurantSignupOtpService';
import { translate } from '../../../i18n/translate';

interface Props {
  restaurantId: string;
  restaurantName: string;
  ownerName?: string;
  language: 'en' | 'sw';
  colors: ThemeColors;
  onSaved: () => Promise<void>;
  onSkip: () => void;
}

const NETWORKS: { id: string; label: string; type: PayoutDestinationType }[] = [
  { id: 'MPESA', label: 'M-Pesa', type: 'MOBILE_MONEY' },
  { id: 'TIGOPESA', label: 'Mixx / Tigo Pesa', type: 'MOBILE_MONEY' },
  { id: 'AIRTELMONEY', label: 'Airtel Money', type: 'MOBILE_MONEY' },
  { id: 'HALOPESA', label: 'HaloPesa', type: 'MOBILE_MONEY' },
  { id: 'CRDB', label: 'CRDB Bank', type: 'BANK_ACCOUNT' },
  { id: 'NMB', label: 'NMB Bank', type: 'BANK_ACCOUNT' },
];

export const Step5PayoutSetup: React.FC<Props> = ({
  restaurantId,
  restaurantName,
  ownerName,
  language,
  colors,
  onSaved,
  onSkip,
}) => {
  const isSw = language === 'sw';
  const [provider, setProvider] = useState(NETWORKS[0]);
  const [accountNumber, setAccountNumber] = useState('');
  const [registeredName, setRegisteredName] = useState('');
  const [confirmedOwnership, setConfirmedOwnership] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errMsg, setErrMsg] = useState('');

  const handleSave = async () => {
    setErrMsg('');
    const raw = accountNumber.trim();
    const cleanedNumber =
      provider.type === 'MOBILE_MONEY' ? normalizeTanzaniaPhone(raw) : raw.length >= 6 ? raw : null;

    if (!cleanedNumber) {
      setErrMsg(
        provider.type === 'MOBILE_MONEY'
          ? translate("restaurant.step5PayoutSetup.enterAValidTanzanian", isSw ? 'sw' : 'en')
          : translate("restaurant.step5PayoutSetup.enterAValidBank", isSw ? 'sw' : 'en')
      );
      return;
    }

    if (registeredName.trim().length < 3) {
      setErrMsg(
        translate("restaurant.step5PayoutSetup.enterTheExactRegistered", isSw ? 'sw' : 'en')
      );
      return;
    }

    if (!confirmedOwnership) {
      setErrMsg(
        translate("restaurant.step5PayoutSetup.confirmThatTheRegistered", isSw ? 'sw' : 'en')
      );
      return;
    }

    setSaving(true);
    try {
      const { data, error } = await supabase.functions.invoke('create-payout-destination', {
        body: {
          restaurantId,
          destinationType: provider.type,
          provider: provider.id,
          accountIdentifier: cleanedNumber,
          accountName: registeredName.trim(),
          isDefault: true,
          ownerConfirmedNameMatch: true,
          lookupSource: 'MANUAL',
        },
      });
      if (error || data?.success !== true) {
        throw new Error(data?.message || data?.error || error?.message || 'Failed to save payout account.');
      }
      await onSaved();
    } catch (err: any) {
      setErrMsg(err?.message || (translate("restaurant.step5PayoutSetup.failedToSavePayout", isSw ? 'sw' : 'en')));
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={{ gap: 12 }}>
      <Text style={{ fontSize: Typography.body.fontSize, fontWeight: '800', color: colors.textPrimary }}>
        {translate("restaurant.step5PayoutSetup.5PayoutAccount", isSw ? 'sw' : 'en')}
      </Text>
      <Text style={{ fontSize: Typography.bodySmall.fontSize, color: colors.textSecondary, lineHeight: 19 }}>
        {translate("restaurant.step5PayoutSetup.chooseYourNetworkAnd", isSw ? 'sw' : 'en')}
      </Text>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
        {NETWORKS.map((net) => {
          const active = provider.id === net.id;
          return (
            <TouchableOpacity
              key={net.id}
              style={{
                paddingHorizontal: 11,
                paddingVertical: 8,
                borderRadius: Radii.sm,
                borderWidth: 1,
                borderColor: active ? colors.primary : colors.border,
                backgroundColor: active ? colors.primarySoft : colors.surface,
              }}
              onPress={() => setProvider(net)}
            >
              <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '800', color: active ? colors.primary : colors.textPrimary }}>
                {net.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      <View style={{ gap: 4 }}>
        <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '700', color: colors.textSecondary }}>
          {provider.type === 'MOBILE_MONEY'
            ? translate("restaurant.step5PayoutSetup.mobileMoneyNumber", isSw ? 'sw' : 'en')
            : translate("restaurant.step5PayoutSetup.bankAccountNumber", isSw ? 'sw' : 'en')}
        </Text>
        <TextInput
          style={{ borderWidth: 1, borderColor: colors.border, borderRadius: Radii.sm, padding: 10, color: colors.textPrimary, backgroundColor: colors.surface }}
          keyboardType={provider.type === 'MOBILE_MONEY' ? 'phone-pad' : 'default'}
          value={accountNumber}
          onChangeText={setAccountNumber}
          placeholder={provider.type === 'MOBILE_MONEY' ? '0712 345 678' : '0152...'}
          placeholderTextColor={colors.textMuted}
        />
      </View>

      <View style={{ gap: 4 }}>
        <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '700', color: colors.textSecondary }}>
          {translate("restaurant.step5PayoutSetup.registeredAccountName", isSw ? 'sw' : 'en')}
        </Text>
        <TextInput
          style={{ borderWidth: 1, borderColor: colors.border, borderRadius: Radii.sm, padding: 10, color: colors.textPrimary, backgroundColor: colors.surface }}
          value={registeredName}
          onChangeText={setRegisteredName}
          placeholder={ownerName || restaurantName}
          placeholderTextColor={colors.textMuted}
        />
        {registeredName.trim().length >= 3 && (
          <View style={{ backgroundColor: colors.primarySoft, padding: 8, borderRadius: Radii.sm }}>
            <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '800', color: colors.primary }}>
              {translate("restaurant.step5PayoutSetup.registeredNameCheckedBy", isSw ? 'sw' : 'en', { v0: registeredName.trim() })}
            </Text>
          </View>
        )}
      </View>

      <TouchableOpacity
        style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 4 }}
        onPress={() => setConfirmedOwnership((v) => !v)}
      >
        <Ionicons
          name={confirmedOwnership ? 'checkbox' : 'square-outline'}
          size={22}
          color={confirmedOwnership ? colors.success : colors.textSecondary}
        />
        <Text style={{ flex: 1, fontSize: Typography.bodySmall.fontSize, color: colors.textPrimary, fontWeight: '600' }}>
          {translate("restaurant.step5PayoutSetup.iConfirmThisRegistered", isSw ? 'sw' : 'en', { v0: restaurantName })}
        </Text>
      </TouchableOpacity>

      {!!errMsg && <Text style={{ fontSize: Typography.caption.fontSize, color: colors.danger, fontWeight: '700' }}>{errMsg}</Text>}

      <View style={{ flexDirection: 'row', gap: 10 }}>
        <TouchableOpacity
          style={{ flex: 1, borderWidth: 1, borderColor: colors.border, borderRadius: Radii.md, paddingVertical: 12, alignItems: 'center' }}
          onPress={onSkip}
        >
          <Text style={{ color: colors.textSecondary, fontWeight: '700' }}>{translate("restaurant.step2OpeningHours.skip", isSw ? 'sw' : 'en')}</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={{ flex: 1.5, backgroundColor: colors.primary, borderRadius: Radii.md, paddingVertical: 12, alignItems: 'center' }}
          onPress={() => void handleSave()}
          disabled={saving}
        >
          {saving ? (
            <ActivityIndicator color={colors.onPrimary} />
          ) : (
            <Text style={{ color: colors.onPrimary, fontWeight: '800' }}>
              {translate("restaurant.step5PayoutSetup.savePayoutAccount", isSw ? 'sw' : 'en')}
            </Text>
          )}
        </TouchableOpacity>
      </View>
    </View>
  );
};
