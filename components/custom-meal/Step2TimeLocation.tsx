import React from 'react';
import { View, Text, TextInput, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Typography } from '../../theme/typography';
import { useTheme } from '../../context/ThemeContext';
import { CustomerSavedAddress } from '../../types/domain';
import { formStyles } from './formStyles';
import { CustomMealDraft, CustomMealFormErrors } from './types';
import { translate } from '../../i18n/translate';

export interface Step2Props {
  draft: CustomMealDraft;
  exactAddress: string;
  exactPhone: string;
  savedAddresses: CustomerSavedAddress[];
  errors: CustomMealFormErrors;
  onChange: (updates: Partial<CustomMealDraft>) => void;
  onAddressChange: (address: string) => void;
  onPhoneChange: (phone: string) => void;
  language: 'en' | 'sw';
}

export const Step2TimeLocation: React.FC<Step2Props> = ({
  draft,
  exactAddress,
  exactPhone,
  savedAddresses,
  errors,
  onChange,
  onAddressChange,
  onPhoneChange,
  language,
}) => {
  const { colors } = useTheme();

  const handleSelectSavedAddress = (addr: CustomerSavedAddress) => {
    onChange({
      selectedSavedAddressId: addr.id,
      customerArea: addr.areaName || addr.city || '',
      landmark: addr.deliveryInstructions || '',
    });
    onAddressChange(addr.streetAddress || '');
  };

  return (
    <View style={formStyles.container}>
      {/* Fulfillment Mode */}
      <View style={formStyles.inputGroup}>
        <Text style={[formStyles.label, { color: colors.text }]}>
          {translate("customer.step2TimeLocation.fulfillmentMethod", language)}
        </Text>
        <View style={formStyles.rowTwoCols}>
          <TouchableOpacity
            style={[styles.modeBtn, {
              backgroundColor: draft.fulfillmentMode === 'RESTAURANT_DELIVERY' ? colors.primary : colors.surface,
              borderColor: draft.fulfillmentMode === 'RESTAURANT_DELIVERY' ? colors.primary : colors.border,
            }]}
            onPress={() => onChange({ fulfillmentMode: 'RESTAURANT_DELIVERY' })}
          >
            <Ionicons name="bicycle-outline" size={18} color={draft.fulfillmentMode === 'RESTAURANT_DELIVERY' ? colors.white : colors.text} />
            <Text style={[styles.modeBtnText, { color: draft.fulfillmentMode === 'RESTAURANT_DELIVERY' ? colors.white : colors.text }]}>
              {translate("customer.step2TimeLocation.delivery", language)}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.modeBtn, {
              backgroundColor: draft.fulfillmentMode === 'PICKUP' ? colors.primary : colors.surface,
              borderColor: draft.fulfillmentMode === 'PICKUP' ? colors.primary : colors.border,
            }]}
            onPress={() => onChange({ fulfillmentMode: 'PICKUP' })}
          >
            <Ionicons name="bag-handle-outline" size={18} color={draft.fulfillmentMode === 'PICKUP' ? colors.white : colors.text} />
            <Text style={[styles.modeBtnText, { color: draft.fulfillmentMode === 'PICKUP' ? colors.white : colors.text }]}>
              {translate("customer.step2TimeLocation.selfPickup", language)}
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Preparation Lead Time */}
      <View style={formStyles.inputGroup}>
        <Text style={[formStyles.label, { color: colors.text }]}>
          {translate("customer.step2TimeLocation.desiredPreparationTimeHours", language)}
        </Text>
        <View style={formStyles.chipsRow}>
          {['2', '4', '8', '24'].map((h) => {
            const isSelected = draft.leadTimeHours === h;
            return (
              <TouchableOpacity
                key={h}
                style={[formStyles.chip, { backgroundColor: isSelected ? colors.primary : colors.surface, borderColor: isSelected ? colors.primary : colors.border }]}
                onPress={() => onChange({ leadTimeHours: h })}
              >
                <Text style={[formStyles.chipText, { color: isSelected ? colors.textInverse : colors.text }]}>
                  {h} {translate("customer.step2TimeLocation.hrs", language)}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
        <TextInput
          style={[formStyles.input, { marginTop: 6, backgroundColor: colors.surface, borderColor: colors.border, color: colors.text }]}
          value={draft.leadTimeHours}
          onChangeText={(leadTimeHours) => onChange({ leadTimeHours })}
          keyboardType="numeric"
          placeholder="4"
          placeholderTextColor={colors.textSecondary}
        />
      </View>

      {/* Saved Addresses */}
      {savedAddresses.length > 0 && (
        <View style={formStyles.inputGroup}>
          <Text style={[formStyles.label, { color: colors.text }]}>
            {translate("customer.step2TimeLocation.useASavedAddress", language)}
          </Text>
          <View style={formStyles.chipsRow}>
            {savedAddresses.map((addr) => {
              const isSelected = draft.selectedSavedAddressId === addr.id;
              return (
                <TouchableOpacity
                  key={addr.id}
                  style={[formStyles.chip, { backgroundColor: isSelected ? colors.primary : colors.surface, borderColor: isSelected ? colors.primary : colors.border }]}
                  onPress={() => handleSelectSavedAddress(addr)}
                >
                  <Text style={[formStyles.chipText, { color: isSelected ? colors.textInverse : colors.text }]}>
                     {addr.label || addr.areaName || 'Saved'}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>
      )}

      {/* Neighborhood Area */}
      <View style={formStyles.inputGroup}>
        <Text style={[formStyles.label, { color: colors.text }]}>
          {translate("customer.step2TimeLocation.neighborhoodArea", language)}
        </Text>
        <TextInput
          style={[formStyles.input, { backgroundColor: colors.surface, borderColor: errors.customerArea ? colors.error : colors.border, color: colors.text }]}
          value={draft.customerArea}
          onChangeText={(customerArea) => onChange({ customerArea, selectedSavedAddressId: undefined })}
          placeholder="e.g. Mikocheni B, Mtaa wa Chuo"
          placeholderTextColor={colors.textSecondary}
        />
        {errors.customerArea ? <Text style={[formStyles.fieldError, { color: colors.error }]}>{errors.customerArea}</Text> : null}
      </View>

      {/* Landmark */}
      <View style={formStyles.inputGroup}>
        <Text style={[formStyles.label, { color: colors.text }]}>
          {translate("customer.step2TimeLocation.landmarkOptional", language)}
        </Text>
        <TextInput
          style={[formStyles.input, { backgroundColor: colors.surface, borderColor: colors.border, color: colors.text }]}
          value={draft.landmark}
          onChangeText={(landmark) => onChange({ landmark })}
          placeholder={translate("customer.step2TimeLocation.nearShoppersPlaza", language)}
          placeholderTextColor={colors.textSecondary}
        />
      </View>

      {/* Privacy Notice Banner */}
      <View style={[styles.privacyBox, { backgroundColor: `${colors.primary}12`, borderColor: colors.border }]}>
        <Ionicons name="shield-checkmark" size={18} color={colors.primary} />
        <View style={{ flex: 1, marginLeft: Spacing.xs }}>
          <Text style={[styles.privacyTitle, { color: colors.text }]}>
            {translate("customer.step2TimeLocation.delayedAddressPrivacy", language)}
          </Text>
          <Text style={[styles.privacyDesc, { color: colors.textSecondary }]}>
            {translate("customer.step2TimeLocation.chefsOnlySeeYour", language)}
          </Text>
        </View>
      </View>

      {/* House / Street Address */}
      <View style={formStyles.inputGroup}>
        <Text style={[formStyles.label, { color: colors.text }]}>
          {translate("customer.step2TimeLocation.houseStreetAddress", language)}
        </Text>
        <TextInput
          style={[formStyles.input, { backgroundColor: colors.surface, borderColor: colors.border, color: colors.text }]}
          value={exactAddress}
          onChangeText={onAddressChange}
          placeholder={translate("customer.step2TimeLocation.house42RoseGarden", language)}
          placeholderTextColor={colors.textSecondary}
        />
      </View>

      {/* Contact Phone */}
      <View style={formStyles.inputGroup}>
        <Text style={[formStyles.label, { color: colors.text }]}>
          {translate("customer.step2TimeLocation.contactPhoneNumber", language)}
        </Text>
        <TextInput
          style={[formStyles.input, { backgroundColor: colors.surface, borderColor: errors.exactPhone ? colors.error : colors.border, color: colors.text }]}
          value={exactPhone}
          onChangeText={onPhoneChange}
          keyboardType="phone-pad"
          placeholder="+255 712 345 678"
          placeholderTextColor={colors.textSecondary}
        />
        {errors.exactPhone ? <Text style={[formStyles.fieldError, { color: colors.error }]}>{errors.exactPhone}</Text> : null}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  modeBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: Spacing.md,
    borderRadius: Radii.md,
    borderWidth: 1,
    gap: Spacing.xs,
  },
  modeBtnText: {
    ...Typography.bodySmall,
    fontWeight: '700',
  },
  privacyBox: {
    flexDirection: 'row',
    padding: Spacing.sm + 2,
    borderRadius: Radii.md,
    borderWidth: 1,
    marginVertical: Spacing.xs,
  },
  privacyTitle: {
    ...Typography.bodySmall,
    fontWeight: '700',
    marginBottom: 2,
  },
  privacyDesc: {
    ...Typography.caption,
    lineHeight: 16,
  },
});
