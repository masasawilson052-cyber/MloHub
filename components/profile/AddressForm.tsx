import React, { useState } from 'react';
import { StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { Radii } from '../../theme/radius';
import { Spacing } from '../../theme/spacing';
import { Typography } from '../../theme/typography';
import { CustomerSavedAddress } from '../../types/domain';
import { PinPickerMap } from '../maps/PinPickerMap';

const LABEL_CHIPS = ['Home', 'Work', 'Other'] as const;

export interface AddressFormValues {
  label: string;
  streetAddress: string;
  deliveryInstructions: string;
  latitude: number | null;
  longitude: number | null;
}

export interface AddressFormProps {
  initial?: CustomerSavedAddress | null;
  saving?: boolean;
  onSave: (_values: AddressFormValues) => Promise<void>;
  onCancel: () => void;
}

export const AddressForm: React.FC<AddressFormProps> = ({
  initial,
  saving = false,
  onSave,
  onCancel,
}) => {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const [label, setLabel] = useState(initial?.label || 'Home');
  const [streetAddress, setStreetAddress] = useState(initial?.streetAddress || '');
  const [landmark, setLandmark] = useState(initial?.deliveryInstructions || '');
  const [pin, setPin] = useState<{ lat: number; lng: number } | null>(
    initial?.latitude != null && initial?.longitude != null
      ? { lat: initial.latitude, lng: initial.longitude }
      : null
  );

  const handleSubmit = async () => {
    if (!streetAddress.trim()) return;
    await onSave({
      label: label.trim() || 'Home',
      streetAddress: streetAddress.trim(),
      deliveryInstructions: landmark.trim(),
      latitude: pin?.lat ?? null,
      longitude: pin?.lng ?? null,
    });
  };

  return (
    <View style={styles.container}>
      <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>
        {t('profileAddressLabelPrompt')}
      </Text>
      <View style={styles.chipsRow}>
        {LABEL_CHIPS.map((chip) => {
          const active = label === chip;
          return (
            <TouchableOpacity
              key={chip}
              onPress={() => setLabel(chip)}
              style={[
                styles.chip,
                {
                  backgroundColor: active ? colors.primary : colors.surfaceMuted,
                  borderColor: active ? colors.primary : colors.border,
                },
              ]}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
            >
              <Text
                style={[
                  styles.chipText,
                  { color: active ? colors.textInverse : colors.textPrimary },
                ]}
              >
                {chip}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      <TextInput
        value={label}
        onChangeText={setLabel}
        placeholder={t('profileAddressLabelPrompt')}
        placeholderTextColor={colors.inputPlaceholder}
        style={[
          styles.input,
          {
            backgroundColor: colors.inputBackground,
            borderColor: colors.inputBorder,
            color: colors.textPrimary,
          },
        ]}
      />

      <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>
        {t('profileAddressLineLabel')}
      </Text>
      <TextInput
        value={streetAddress}
        onChangeText={setStreetAddress}
        placeholder={t('profileAddressLineLabel')}
        placeholderTextColor={colors.inputPlaceholder}
        style={[
          styles.input,
          {
            backgroundColor: colors.inputBackground,
            borderColor: colors.inputBorder,
            color: colors.textPrimary,
          },
        ]}
      />

      <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>
        {t('profileAddressLandmarkLabel')}
      </Text>
      <TextInput
        value={landmark}
        onChangeText={setLandmark}
        placeholder={t('profileAddressLandmarkLabel')}
        placeholderTextColor={colors.inputPlaceholder}
        style={[
          styles.input,
          {
            backgroundColor: colors.inputBackground,
            borderColor: colors.inputBorder,
            color: colors.textPrimary,
          },
        ]}
      />

      <View style={styles.mapWrap}>
        <PinPickerMap
          latitude={pin?.lat ?? -6.7924}
          longitude={pin?.lng ?? 39.2083}
          onChangeLocation={({ latitude: nextLat, longitude: nextLng }) =>
            setPin({ lat: nextLat, lng: nextLng })
          }
          showLandmarkInput={false}
          height={190}
        />
      </View>

      <View style={styles.footer}>
        <TouchableOpacity
          onPress={onCancel}
          style={[styles.cancelBtn, { borderColor: colors.border }]}
          accessibilityRole="button"
        >
          <Text style={[styles.cancelText, { color: colors.textPrimary }]}>
            {t('profileBackLabel')}
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => void handleSubmit()}
          disabled={saving || !streetAddress.trim()}
          style={[
            styles.saveBtn,
            { backgroundColor: colors.primary, opacity: saving || !streetAddress.trim() ? 0.55 : 1 },
          ]}
          accessibilityRole="button"
        >
          <Text style={[styles.saveText, { color: colors.textInverse }]}>
            {t('profileAddressSaveBtn')}
          </Text>
        </TouchableOpacity>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    gap: Spacing.sm,
  },
  fieldLabel: {
    ...Typography.label,
  },
  chipsRow: {
    flexDirection: 'row',
    gap: Spacing.xs,
  },
  chip: {
    borderRadius: Radii.pill,
    borderWidth: 1,
    paddingHorizontal: Spacing.md,
    paddingVertical: 6,
  },
  chipText: {
    ...Typography.caption,
  },
  input: {
    ...Typography.body,
    borderRadius: Radii.md,
    borderWidth: 1,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
  },
  mapWrap: {
    height: 190,
    borderRadius: Radii.md,
    overflow: 'hidden',
  },
  footer: {
    flexDirection: 'row',
    gap: Spacing.sm,
    marginTop: Spacing.xs,
  },
  cancelBtn: {
    borderRadius: Radii.md,
    borderWidth: 1,
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.sm,
    alignItems: 'center',
  },
  cancelText: {
    ...Typography.label,
  },
  saveBtn: {
    flex: 1,
    borderRadius: Radii.md,
    paddingVertical: Spacing.sm,
    alignItems: 'center',
  },
  saveText: {
    ...Typography.label,
  },
});
