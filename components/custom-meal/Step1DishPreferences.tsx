import { pickLocalized } from '../../i18n/translate';
import React from 'react';
import { View, Text, TextInput, TouchableOpacity, StyleSheet } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { formStyles } from './formStyles';
import {
  CustomMealDraft,
  CustomMealFormErrors,
  OCCASIONS,
  SPICE_LEVELS,
  DIETARY_OPTIONS,
  ALLERGEN_OPTIONS,
} from './types';
import { translate } from '../../i18n/translate';

export interface Step1Props {
  draft: CustomMealDraft;
  errors: CustomMealFormErrors;
  onChange: (updates: Partial<CustomMealDraft>) => void;
  language: 'en' | 'sw';
}

export const Step1DishPreferences: React.FC<Step1Props> = ({
  draft,
  errors,
  onChange,
  language,
}) => {
  const { colors } = useTheme();

  const toggleDietary = (item: string) => {
    const list = draft.selectedDietary || [];
    onChange({ selectedDietary: list.includes(item) ? list.filter((x) => x !== item) : [...list, item] });
  };

  const toggleAllergen = (item: string) => {
    const list = draft.selectedAllergens || [];
    onChange({ selectedAllergens: list.includes(item) ? list.filter((x) => x !== item) : [...list, item] });
  };

  return (
    <View style={formStyles.container}>
      {/* Dish Name */}
      <View style={formStyles.inputGroup}>
        <Text style={[formStyles.label, { color: colors.text }]}>
          {translate("customer.step1DishPreferences.dishNameConcept", language)}
        </Text>
        <TextInput
          style={[formStyles.input, { backgroundColor: colors.surface, borderColor: errors.dishTitle ? colors.error : colors.border, color: colors.text }]}
          value={draft.dishTitle}
          onChangeText={(dishTitle) => onChange({ dishTitle })}
          placeholder={translate("customer.step1DishPreferences.eGZanzibarGoat", language)}
          placeholderTextColor={colors.textSecondary}
        />
        {errors.dishTitle ? <Text style={[formStyles.fieldError, { color: colors.error }]}>{errors.dishTitle}</Text> : null}
      </View>

      {/* Occasion */}
      <View style={formStyles.inputGroup}>
        <Text style={[formStyles.label, { color: colors.text }]}>
          {translate("customer.step1DishPreferences.occasion", language)}
        </Text>
        <View style={formStyles.chipsRow}>
          {OCCASIONS.map((occ) => {
            const isSelected = draft.occasion === occ.id;
            return (
              <TouchableOpacity
                key={occ.id}
                style={[formStyles.chip, { backgroundColor: isSelected ? colors.primary : colors.surface, borderColor: isSelected ? colors.primary : colors.border }]}
                onPress={() => onChange({ occasion: occ.id })}
              >
                <Text style={[formStyles.chipText, { color: isSelected ? colors.textInverse : colors.text }]}>
                  {pickLocalized(language, occ.label, occ.labelSw)}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      {/* Servings */}
      <View style={formStyles.inputGroup}>
        <Text style={[formStyles.label, { color: colors.text }]}>
          {translate("customer.step1DishPreferences.numberOfPeopleServings", language)}
        </Text>
        <View style={formStyles.chipsRow}>
          {['1', '2', '4', '6', '10', '20+'].map((s) => {
            const isSelected = draft.servings === s;
            return (
              <TouchableOpacity
                key={s}
                style={[formStyles.chip, { backgroundColor: isSelected ? colors.primary : colors.surface, borderColor: isSelected ? colors.primary : colors.border }]}
                onPress={() => onChange({ servings: s })}
              >
                <Text style={[formStyles.chipText, { color: isSelected ? colors.textInverse : colors.text }]}>
                  {s} {pickLocalized(language, s === '1' ? 'Person' : 'People', (s === '1' ? 'Mtu' : 'Watu'))}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
        <TextInput
          style={[formStyles.input, { marginTop: 6, backgroundColor: colors.surface, borderColor: errors.servings ? colors.error : colors.border, color: colors.text }]}
          value={draft.servings}
          onChangeText={(servings) => onChange({ servings })}
          keyboardType="numeric"
          placeholder="2"
          placeholderTextColor={colors.textSecondary}
        />
        {errors.servings ? <Text style={[formStyles.fieldError, { color: colors.error }]}>{errors.servings}</Text> : null}
      </View>

      {/* Spice Level */}
      <View style={formStyles.inputGroup}>
        <Text style={[formStyles.label, { color: colors.text }]}>
          {translate("customer.step1DishPreferences.spiceLevel", language)}
        </Text>
        <View style={formStyles.chipsRow}>
          {SPICE_LEVELS.map((sp) => {
            const isSelected = draft.spiceLevel === sp.id;
            return (
              <TouchableOpacity
                key={sp.id}
                style={[formStyles.chip, { backgroundColor: isSelected ? colors.primary : colors.surface, borderColor: isSelected ? colors.primary : colors.border }]}
                onPress={() => onChange({ spiceLevel: sp.id })}
              >
                <Text style={[formStyles.chipText, { color: isSelected ? colors.textInverse : colors.text }]}>
                  {pickLocalized(language, sp.label, sp.labelSw)}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      {/* Dietary Tags */}
      <View style={formStyles.inputGroup}>
        <Text style={[formStyles.label, { color: colors.text }]}>
          {translate("customer.step1DishPreferences.dietaryPreferences", language)}
        </Text>
        <View style={formStyles.chipsRow}>
          {DIETARY_OPTIONS.map((tag) => {
            const isSelected = draft.selectedDietary.includes(tag);
            return (
              <TouchableOpacity
                key={tag}
                style={[formStyles.chip, { backgroundColor: isSelected ? colors.primary : colors.surface, borderColor: isSelected ? colors.primary : colors.border }]}
                onPress={() => toggleDietary(tag)}
              >
                <Text style={[formStyles.chipText, { color: isSelected ? colors.textInverse : colors.text }]}>
                  {isSelected ? '✓ ' : ''}{tag}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      {/* Allergens */}
      <View style={formStyles.inputGroup}>
        <Text style={[formStyles.label, { color: colors.text }]}>
          {translate("customer.step1DishPreferences.allergiesSensitivities", language)}
        </Text>
        <View style={formStyles.chipsRow}>
          {ALLERGEN_OPTIONS.map((alg) => {
            const isSelected = draft.selectedAllergens.includes(alg);
            return (
              <TouchableOpacity
                key={alg}
                style={[formStyles.chip, { backgroundColor: isSelected ? colors.error : colors.surface, borderColor: isSelected ? colors.error : colors.border }]}
                onPress={() => toggleAllergen(alg)}
              >
                <Text style={[formStyles.chipText, { color: isSelected ? colors.white : colors.text }]}>
                  {isSelected ? '⚠️ ' : ''}{alg}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      {/* Special Instructions */}
      <View style={formStyles.inputGroup}>
        <Text style={[formStyles.label, { color: colors.text }]}>
          {translate("customer.step1DishPreferences.specialPreparationNotesOptional", language)}
        </Text>
        <TextInput
          style={[formStyles.input, styles.textArea, { backgroundColor: colors.surface, borderColor: colors.border, color: colors.text }]}
          value={draft.description}
          onChangeText={(description) => onChange({ description })}
          multiline
          numberOfLines={3}
          placeholder={translate("customer.step1DishPreferences.eGLowOil", language)}
          placeholderTextColor={colors.textSecondary}
        />
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  textArea: {
    minHeight: 70,
    textAlignVertical: 'top',
  },
});
