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
          {language === 'sw' ? 'Njia ya Kupokea Chakula *' : 'Fulfillment Method *'}
        </Text>
        <View style={formStyles.rowTwoCols}>
          <TouchableOpacity
            style={[styles.modeBtn, {
              backgroundColor: draft.fulfillmentMode === 'RESTAURANT_DELIVERY' ? colors.primary : colors.surface,
              borderColor: draft.fulfillmentMode === 'RESTAURANT_DELIVERY' ? colors.primary : colors.border,
            }]}
            onPress={() => onChange({ fulfillmentMode: 'RESTAURANT_DELIVERY' })}
          >
            <Ionicons name="bicycle-outline" size={18} color={draft.fulfillmentMode === 'RESTAURANT_DELIVERY' ? '#FFFFFF' : colors.text} />
            <Text style={[styles.modeBtnText, { color: draft.fulfillmentMode === 'RESTAURANT_DELIVERY' ? '#FFFFFF' : colors.text }]}>
              {language === 'sw' ? 'Nileteeni (Delivery)' : 'Delivery'}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.modeBtn, {
              backgroundColor: draft.fulfillmentMode === 'PICKUP' ? colors.primary : colors.surface,
              borderColor: draft.fulfillmentMode === 'PICKUP' ? colors.primary : colors.border,
            }]}
            onPress={() => onChange({ fulfillmentMode: 'PICKUP' })}
          >
            <Ionicons name="bag-handle-outline" size={18} color={draft.fulfillmentMode === 'PICKUP' ? '#FFFFFF' : colors.text} />
            <Text style={[styles.modeBtnText, { color: draft.fulfillmentMode === 'PICKUP' ? '#FFFFFF' : colors.text }]}>
              {language === 'sw' ? 'Nitachukua Mwenyewe' : 'Self Pickup'}
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Preparation Lead Time */}
      <View style={formStyles.inputGroup}>
        <Text style={[formStyles.label, { color: colors.text }]}>
          {language === 'sw' ? 'Muda Unaohitajika wa Maandalizi (Saa)' : 'Desired Preparation Time (Hours)'}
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
                  {h} {language === 'sw' ? 'Saa' : 'Hrs'}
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
            {language === 'sw' ? 'Tumia Anwani Iliyohifadhiwa' : 'Use a Saved Address'}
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
                    📍 {addr.label || addr.areaName || 'Saved'}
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
          {language === 'sw' ? 'Eneo la Mtaa *' : 'Neighborhood Area *'}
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
          {language === 'sw' ? 'Kituo / Alama ya Eneo (Hiari)' : 'Landmark (Optional)'}
        </Text>
        <TextInput
          style={[formStyles.input, { backgroundColor: colors.surface, borderColor: colors.border, color: colors.text }]}
          value={draft.landmark}
          onChangeText={(landmark) => onChange({ landmark })}
          placeholder={language === 'sw' ? 'Karibu na Shoppers Plaza' : 'Near Shoppers Plaza'}
          placeholderTextColor={colors.textSecondary}
        />
      </View>

      {/* Privacy Notice Banner */}
      <View style={[styles.privacyBox, { backgroundColor: `${colors.primary}12`, borderColor: colors.border }]}>
        <Ionicons name="shield-checkmark" size={18} color={colors.primary} />
        <View style={{ flex: 1, marginLeft: Spacing.xs }}>
          <Text style={[styles.privacyTitle, { color: colors.text }]}>
            {language === 'sw' ? '🔒 Faragha ya Anwani Imehakikishwa' : '🔒 Delayed Address Privacy'}
          </Text>
          <Text style={[styles.privacyDesc, { color: colors.textSecondary }]}>
            {language === 'sw'
              ? 'Wapishi wanaona eneo lako kuu pekee. Namba ya nyumba na simu vimefichwa hadi utakapokubali ofa ya mpishi.'
              : 'Chefs only see your broad area. Exact house address and phone stay private until you accept a quote.'}
          </Text>
        </View>
      </View>

      {/* House / Street Address */}
      <View style={formStyles.inputGroup}>
        <Text style={[formStyles.label, { color: colors.text }]}>
          {language === 'sw' ? 'Anwani ya Nyumba / Barabara' : 'House / Street Address'}
        </Text>
        <TextInput
          style={[formStyles.input, { backgroundColor: colors.surface, borderColor: colors.border, color: colors.text }]}
          value={exactAddress}
          onChangeText={onAddressChange}
          placeholder={language === 'sw' ? 'Nyumba 42, Barabara ya Rose Garden' : 'House 42, Rose Garden Rd'}
          placeholderTextColor={colors.textSecondary}
        />
      </View>

      {/* Contact Phone */}
      <View style={formStyles.inputGroup}>
        <Text style={[formStyles.label, { color: colors.text }]}>
          {language === 'sw' ? 'Namba ya Simu ya Mawasiliano' : 'Contact Phone Number'}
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
