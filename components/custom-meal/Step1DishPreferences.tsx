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
          {language === 'sw' ? 'Jina la Chakula / Dhana ya Mlo *' : 'Dish Name / Concept *'}
        </Text>
        <TextInput
          style={[formStyles.input, { backgroundColor: colors.surface, borderColor: errors.dishTitle ? colors.error : colors.border, color: colors.text }]}
          value={draft.dishTitle}
          onChangeText={(dishTitle) => onChange({ dishTitle })}
          placeholder={language === 'sw' ? 'Mf. Biryani ya Mbuzi ya Kizanzibari' : 'e.g. Zanzibar Goat Biryani'}
          placeholderTextColor={colors.textSecondary}
        />
        {errors.dishTitle ? <Text style={[formStyles.fieldError, { color: colors.error }]}>{errors.dishTitle}</Text> : null}
      </View>

      {/* Occasion */}
      <View style={formStyles.inputGroup}>
        <Text style={[formStyles.label, { color: colors.text }]}>
          {language === 'sw' ? 'Aina ya Tukio' : 'Occasion'}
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
                  {language === 'sw' ? occ.labelSw : occ.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      {/* Servings */}
      <View style={formStyles.inputGroup}>
        <Text style={[formStyles.label, { color: colors.text }]}>
          {language === 'sw' ? 'Idadi ya Watu (Walaji) *' : 'Number of People (Servings) *'}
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
                  {s} {language === 'sw' ? (s === '1' ? 'Mtu' : 'Watu') : s === '1' ? 'Person' : 'People'}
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
          {language === 'sw' ? 'Kiwango cha Pilipili' : 'Spice Level'}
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
                  {language === 'sw' ? sp.labelSw : sp.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      {/* Dietary Tags */}
      <View style={formStyles.inputGroup}>
        <Text style={[formStyles.label, { color: colors.text }]}>
          {language === 'sw' ? 'Mapendeleo ya Lishe' : 'Dietary Preferences'}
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
          {language === 'sw' ? 'Vizio / Mzio (Allergies)' : 'Allergies & Sensitivities'}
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
                <Text style={[formStyles.chipText, { color: isSelected ? '#FFFFFF' : colors.text }]}>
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
          {language === 'sw' ? 'Maelezo Maalum ya Upishi (Hiari)' : 'Special Preparation Notes (Optional)'}
        </Text>
        <TextInput
          style={[formStyles.input, styles.textArea, { backgroundColor: colors.surface, borderColor: colors.border, color: colors.text }]}
          value={draft.description}
          onChangeText={(description) => onChange({ description })}
          multiline
          numberOfLines={3}
          placeholder={language === 'sw' ? 'Mf. Mafuta kidogo, marinade ya limao...' : 'e.g. Low oil, lemon marinade...'}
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
