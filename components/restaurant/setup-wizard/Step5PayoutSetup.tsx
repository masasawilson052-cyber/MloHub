import React, { useState } from 'react';
import { View, Text, TouchableOpacity, TextInput, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Radii } from '../../../constants/theme';
import { ThemeColors } from '../../../theme/palettes';
import { PayoutDestinationType } from '../../../types/domain';
import { supabase } from '../../../lib/supabase';
import { normalizeTanzaniaPhone } from '../../../services/RestaurantSignupOtpService';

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
          ? isSw
            ? 'Weka namba sahihi ya simu ya Tanzania (mfano 0712 345 678).'
            : 'Enter a valid Tanzanian mobile money number (e.g. 0712 345 678).'
          : isSw
          ? 'Weka namba sahihi ya akaunti ya benki.'
          : 'Enter a valid bank account number.'
      );
      return;
    }

    if (registeredName.trim().length < 3) {
      setErrMsg(
        isSw
          ? 'Andika jina kamili lililosajiliwa kwenye laini au akaunti hii.'
          : 'Enter the exact registered name on this mobile wallet or bank account.'
      );
      return;
    }

    if (!confirmedOwnership) {
      setErrMsg(
        isSw
          ? 'Thibitisha kuwa jina lililosajiliwa linafanana na mmiliki au biashara.'
          : 'Confirm that the registered name matches the owner or business name.'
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
      setErrMsg(err?.message || (isSw ? 'Imeshindwa kuhifadhi akaunti ya malipo.' : 'Failed to save payout account.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={{ gap: 12 }}>
      <Text style={{ fontSize: 16, fontWeight: '800', color: colors.textPrimary }}>
        {isSw ? '5. Akaunti ya kupokea malipo (Payout)' : '5. Payout account'}
      </Text>
      <Text style={{ fontSize: 13, color: colors.textSecondary, lineHeight: 19 }}>
        {isSw
          ? 'Chagua mtandao na uweke namba yako ya malipo. MloHub hailipi namba ambayo jina lake halifanani na mmiliki au biashara.'
          : 'Choose your network and enter your payout number. MloHub never pays out to a number whose registered name does not match the owner or business.'}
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
              <Text style={{ fontSize: 12, fontWeight: '800', color: active ? colors.primary : colors.textPrimary }}>
                {net.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      <View style={{ gap: 4 }}>
        <Text style={{ fontSize: 12, fontWeight: '700', color: colors.textSecondary }}>
          {provider.type === 'MOBILE_MONEY'
            ? isSw ? 'Namba ya simu ya malipo' : 'Mobile money number'
            : isSw ? 'Namba ya akaunti ya benki' : 'Bank account number'}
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
        <Text style={{ fontSize: 12, fontWeight: '700', color: colors.textSecondary }}>
          {isSw ? 'Jina lililosajiliwa kwenye laini / akaunti' : 'Registered account name'}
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
            <Text style={{ fontSize: 12, fontWeight: '800', color: colors.primary }}>
              {isSw
                ? `Jina lililosajiliwa: ${registeredName.trim()} (litahakikiwa na msimamizi kabla ya kuzindua)`
                : `Registered name: ${registeredName.trim()} (checked by admin at launch review)`}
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
        <Text style={{ flex: 1, fontSize: 12.5, color: colors.textPrimary, fontWeight: '600' }}>
          {isSw
            ? `Nathibitisha jina hili ni la mmiliki au "${restaurantName}".`
            : `I confirm this registered name belongs to the owner or "${restaurantName}".`}
        </Text>
      </TouchableOpacity>

      {!!errMsg && <Text style={{ fontSize: 12, color: colors.danger, fontWeight: '700' }}>{errMsg}</Text>}

      <View style={{ flexDirection: 'row', gap: 10 }}>
        <TouchableOpacity
          style={{ flex: 1, borderWidth: 1, borderColor: colors.border, borderRadius: Radii.md, paddingVertical: 12, alignItems: 'center' }}
          onPress={onSkip}
        >
          <Text style={{ color: colors.textSecondary, fontWeight: '700' }}>{isSw ? 'Ruka' : 'Skip'}</Text>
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
              {isSw ? 'Hifadhi Akaunti →' : 'Save Payout Account →'}
            </Text>
          )}
        </TouchableOpacity>
      </View>
    </View>
  );
};
