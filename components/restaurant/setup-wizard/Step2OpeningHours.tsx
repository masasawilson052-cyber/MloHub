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

const DAY_LABELS = [
  { dow: 1, en: 'Mon', sw: 'Jtt' },
  { dow: 2, en: 'Tue', sw: 'Jnn' },
  { dow: 3, en: 'Wed', sw: 'Jtn' },
  { dow: 4, en: 'Thu', sw: 'Alh' },
  { dow: 5, en: 'Fri', sw: 'Iju' },
  { dow: 6, en: 'Sat', sw: 'Jms' },
  { dow: 0, en: 'Sun', sw: 'Jpl' },
];

export const Step2OpeningHours: React.FC<Props> = ({
  branchId,
  language,
  colors,
  onSaved,
  onSkip,
}) => {
  const isSw = language === 'sw';
  const [openDays, setOpenDays] = useState<number[]>([1, 2, 3, 4, 5, 6, 0]);
  const [opensAt, setOpensAt] = useState('08:00');
  const [closesAt, setClosesAt] = useState('22:00');
  const [saving, setSaving] = useState(false);
  const [errMsg, setErrMsg] = useState('');

  const toggleDay = (dow: number) => {
    setOpenDays((prev) => (prev.includes(dow) ? prev.filter((d) => d !== dow) : [...prev, dow]));
  };

  const applyPreset = (days: number[], open: string, close: string) => {
    setOpenDays(days);
    setOpensAt(open);
    setClosesAt(close);
  };

  const handleSave = async () => {
    if (!branchId) {
      setErrMsg(translate("restaurant.step2OpeningHours.noActiveBranchFound", isSw ? 'sw' : 'en'));
      return;
    }
    if (!/^\d{2}:\d{2}$/.test(opensAt) || !/^\d{2}:\d{2}$/.test(closesAt)) {
      setErrMsg(translate("restaurant.step2OpeningHours.useHhMmFormat", isSw ? 'sw' : 'en'));
      return;
    }
    setErrMsg('');
    setSaving(true);
    try {
      const rows = [0, 1, 2, 3, 4, 5, 6].map((dow) => ({
        dayOfWeek: dow,
        serviceType: 'PICKUP' as const,
        opensAt,
        closesAt,
        isClosed: !openDays.includes(dow),
      }));
      await BranchOperationsRepository.upsertOperatingHours(branchId, rows);
      await onSaved();
    } catch (err: any) {
      setErrMsg(err?.message || (translate("restaurant.step2OpeningHours.failedToSaveOpening", isSw ? 'sw' : 'en')));
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={{ gap: 12 }}>
      <Text style={{ fontSize: Typography.body.fontSize, fontWeight: '800', color: colors.textPrimary }}>
        {translate("restaurant.step2OpeningHours.2OpeningHours", isSw ? 'sw' : 'en')}
      </Text>
      <Text style={{ fontSize: Typography.bodySmall.fontSize, color: colors.textSecondary }}>
        {translate("restaurant.step2OpeningHours.customersCanOnlyPlace", isSw ? 'sw' : 'en')}
      </Text>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
        {[
          { label: translate("restaurant.step2OpeningHours.daily080022", isSw ? 'sw' : 'en'), days: [0, 1, 2, 3, 4, 5, 6], o: '08:00', c: '22:00' },
          { label: translate("restaurant.step2OpeningHours.monSat0700", isSw ? 'sw' : 'en'), days: [1, 2, 3, 4, 5, 6], o: '07:00', c: '20:00' },
          { label: translate("restaurant.step2OpeningHours.11002300", isSw ? 'sw' : 'en'), days: [0, 1, 2, 3, 4, 5, 6], o: '11:00', c: '23:00' },
        ].map((p) => (
          <TouchableOpacity
            key={p.label}
            style={{ backgroundColor: colors.primarySoft, paddingHorizontal: 10, paddingVertical: 6, borderRadius: Radii.full }}
            onPress={() => applyPreset(p.days, p.o, p.c)}
          >
            <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '700', color: colors.primary }}>{p.label}</Text>
          </TouchableOpacity>
        ))}
      </View>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
        {DAY_LABELS.map((d) => {
          const active = openDays.includes(d.dow);
          return (
            <TouchableOpacity
              key={d.dow}
              style={{
                paddingHorizontal: 12,
                paddingVertical: 8,
                borderRadius: Radii.sm,
                borderWidth: 1,
                borderColor: active ? colors.primary : colors.border,
                backgroundColor: active ? colors.primarySoft : colors.surface,
              }}
              onPress={() => toggleDay(d.dow)}
            >
              <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '800', color: active ? colors.primary : colors.textSecondary }}>
                {isSw ? d.sw : d.en}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      <View style={{ flexDirection: 'row', gap: 10 }}>
        <View style={{ flex: 1, gap: 4 }}>
          <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '700', color: colors.textSecondary }}>
            {translate("restaurant.step2OpeningHours.opensAt", isSw ? 'sw' : 'en')}
          </Text>
          <TextInput
            style={{ borderWidth: 1, borderColor: colors.border, borderRadius: Radii.sm, padding: 10, color: colors.textPrimary, backgroundColor: colors.surface }}
            value={opensAt}
            onChangeText={setOpensAt}
            placeholder="08:00"
          />
        </View>
        <View style={{ flex: 1, gap: 4 }}>
          <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '700', color: colors.textSecondary }}>
            {translate("restaurant.step2OpeningHours.closesAt", isSw ? 'sw' : 'en')}
          </Text>
          <TextInput
            style={{ borderWidth: 1, borderColor: colors.border, borderRadius: Radii.sm, padding: 10, color: colors.textPrimary, backgroundColor: colors.surface }}
            value={closesAt}
            onChangeText={setClosesAt}
            placeholder="22:00"
          />
        </View>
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
              {translate("restaurant.step2OpeningHours.saveHours", isSw ? 'sw' : 'en')}
            </Text>
          )}
        </TouchableOpacity>
      </View>
    </View>
  );
};
