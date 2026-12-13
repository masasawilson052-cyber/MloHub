import { Typography } from '../../../theme/typography';
import React, { useState } from 'react';
import { View, Text, TouchableOpacity, TextInput, ActivityIndicator } from 'react-native';
import { Radii } from '../../../constants/theme';
import { ThemeColors } from '../../../theme/palettes';
import { BranchOperationsRepository } from '../../../repositories/branchOperations.repository';
import { translate } from '../../../i18n/translate';

interface Props {
  branchId: string | null;
  language: 'en' | 'sw';
  colors: ThemeColors;
  onSaved: () => Promise<void>;
  onSkip: () => void;
}

export const Step4DeliverySettings: React.FC<Props> = ({
  branchId,
  language,
  colors,
  onSaved,
  onSkip,
}) => {
  const isSw = language === 'sw';
  const [pricingMode, setPricingMode] = useState<'ROUTE_DISTANCE' | 'FIXED_ZONE'>('ROUTE_DISTANCE');
  const [baseFee, setBaseFee] = useState('2000');
  const [minFee, setMinFee] = useState('2000');
  const [maxKm, setMaxKm] = useState('10');
  const [saving, setSaving] = useState(false);
  const [errMsg, setErrMsg] = useState('');

  const handleSave = async () => {
    if (!branchId) {
      setErrMsg(translate("restaurant.step2OpeningHours.noActiveBranchFound", isSw ? 'sw' : 'en'));
      return;
    }
    const baseNum = Number(baseFee) || 0;
    const minNum = Number(minFee) || 0;
    const distMeters = Math.max(1000, Math.min(50000, (Number(maxKm) || 10) * 1000));
    setErrMsg('');
    setSaving(true);
    try {
      await BranchOperationsRepository.confirmBranchDeliveryPricing({
        branchId,
        pricingMode,
        baseFeeTzs: baseNum,
        minimumFeeTzs: minNum,
        maxDeliveryDistanceMeters: distMeters,
      });
      await onSaved();
    } catch (err: any) {
      setErrMsg(err?.message || (translate("restaurant.step4DeliverySettings.failedToSaveDelivery", isSw ? 'sw' : 'en')));
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={{ gap: 12 }}>
      <Text style={{ fontSize: Typography.body.fontSize, fontWeight: '800', color: colors.textPrimary }}>
        {translate("restaurant.step4DeliverySettings.4DeliverySettings", isSw ? 'sw' : 'en')}
      </Text>
      <Text style={{ fontSize: Typography.bodySmall.fontSize, color: colors.textSecondary }}>
        {translate("restaurant.step4DeliverySettings.confirmYourDeliveryFee", isSw ? 'sw' : 'en')}
      </Text>

      <View style={{ flexDirection: 'row', gap: 8 }}>
        {[
          { id: 'ROUTE_DISTANCE' as const, en: 'By Distance', sw: 'Kwa Umbali' },
          { id: 'FIXED_ZONE' as const, en: 'Fixed Fee', sw: 'Bei Maalum' },
        ].map((opt) => {
          const active = pricingMode === opt.id;
          return (
            <TouchableOpacity
              key={opt.id}
              style={{
                flex: 1,
                paddingVertical: 10,
                borderRadius: Radii.sm,
                borderWidth: 1,
                borderColor: active ? colors.primary : colors.border,
                backgroundColor: active ? colors.primarySoft : colors.surface,
                alignItems: 'center',
              }}
              onPress={() => setPricingMode(opt.id)}
            >
              <Text style={{ fontSize: Typography.bodySmall.fontSize, fontWeight: '800', color: active ? colors.primary : colors.textPrimary }}>
                {isSw ? opt.sw : opt.en}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      <View style={{ flexDirection: 'row', gap: 10 }}>
        <View style={{ flex: 1, gap: 4 }}>
          <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '700', color: colors.textSecondary }}>
            {translate("restaurant.step4DeliverySettings.baseFeeTzs", isSw ? 'sw' : 'en')}
          </Text>
          <TextInput
            style={{ borderWidth: 1, borderColor: colors.border, borderRadius: Radii.sm, padding: 10, color: colors.textPrimary, backgroundColor: colors.surface }}
            keyboardType="number-pad"
            value={baseFee}
            onChangeText={(v) => setBaseFee(v.replace(/[^0-9]/g, ''))}
          />
        </View>
        <View style={{ flex: 1, gap: 4 }}>
          <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '700', color: colors.textSecondary }}>
            {translate("restaurant.step4DeliverySettings.minimumFeeTzs", isSw ? 'sw' : 'en')}
          </Text>
          <TextInput
            style={{ borderWidth: 1, borderColor: colors.border, borderRadius: Radii.sm, padding: 10, color: colors.textPrimary, backgroundColor: colors.surface }}
            keyboardType="number-pad"
            value={minFee}
            onChangeText={(v) => setMinFee(v.replace(/[^0-9]/g, ''))}
          />
        </View>
      </View>

      <View style={{ gap: 4 }}>
        <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '700', color: colors.textSecondary }}>
          {translate("restaurant.step4DeliverySettings.maximumDeliveryDistanceKm", isSw ? 'sw' : 'en')}
        </Text>
        <TextInput
          style={{ borderWidth: 1, borderColor: colors.border, borderRadius: Radii.sm, padding: 10, color: colors.textPrimary, backgroundColor: colors.surface }}
          keyboardType="number-pad"
          value={maxKm}
          onChangeText={(v) => setMaxKm(v.replace(/[^0-9]/g, ''))}
        />
      </View>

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
              {translate("restaurant.step4DeliverySettings.confirmDelivery", isSw ? 'sw' : 'en')}
            </Text>
          )}
        </TouchableOpacity>
      </View>
    </View>
  );
};
