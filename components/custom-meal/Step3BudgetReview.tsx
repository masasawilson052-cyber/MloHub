import React from 'react';
import { View, Text, TextInput, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Typography } from '../../theme/typography';
import { useTheme } from '../../context/ThemeContext';
import { Button } from '../ui/Button';
import { formStyles } from './formStyles';
import { CustomMealDraft, CustomMealFormErrors, BUDGET_TYPES } from './types';

export interface Step3Props {
  draft: CustomMealDraft;
  exactAddress: string;
  exactPhone: string;
  errors: CustomMealFormErrors;
  isSubmitting: boolean;
  onChange: (updates: Partial<CustomMealDraft>) => void;
  onSubmit: () => void;
  language: 'en' | 'sw';
}

export const Step3BudgetReview: React.FC<Step3Props> = ({
  draft,
  exactAddress,
  exactPhone,
  errors,
  isSubmitting,
  onChange,
  onSubmit,
  language,
}) => {
  const { colors } = useTheme();

  return (
    <View style={formStyles.container}>
      {/* Budget Type Selector */}
      <View style={formStyles.inputGroup}>
        <Text style={[formStyles.label, { color: colors.text }]}>
          {language === 'sw' ? 'Aina ya Bajeti *' : 'Budget Type *'}
        </Text>
        <View style={formStyles.chipsRow}>
          {BUDGET_TYPES.map((bt) => {
            const isSelected = draft.budgetType === bt.id;
            return (
              <TouchableOpacity
                key={bt.id}
                style={[formStyles.chip, { backgroundColor: isSelected ? colors.primary : colors.surface, borderColor: isSelected ? colors.primary : colors.border }]}
                onPress={() => onChange({ budgetType: bt.id })}
              >
                <Text style={[formStyles.chipText, { color: isSelected ? colors.textInverse : colors.text }]}>
                  {language === 'sw' ? bt.labelSw : bt.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      {/* Fixed Budget Input */}
      {draft.budgetType === 'FIXED' && (
        <View style={formStyles.inputGroup}>
          <Text style={[formStyles.label, { color: colors.text }]}>
            {language === 'sw' ? 'Lengo la Bajeti (TZS) * (Kuanzia TZS 5,000)' : 'Target Budget (TZS) * (Min TZS 5,000)'}
          </Text>
          <TextInput
            style={[formStyles.input, { backgroundColor: colors.surface, borderColor: errors.budgetTzs ? colors.error : colors.border, color: colors.text }]}
            value={draft.budgetTzs}
            onChangeText={(budgetTzs) => onChange({ budgetTzs })}
            keyboardType="numeric"
            placeholder="20,000"
            placeholderTextColor={colors.textSecondary}
          />
          {errors.budgetTzs ? <Text style={[formStyles.fieldError, { color: colors.error }]}>{errors.budgetTzs}</Text> : null}
        </View>
      )}

      {/* Range Budget Inputs */}
      {draft.budgetType === 'RANGE' && (
        <View style={formStyles.rowTwoCols}>
          <View style={[formStyles.inputGroup, { flex: 1 }]}>
            <Text style={[formStyles.label, { color: colors.text }]}>
              {language === 'sw' ? 'Kiwango cha Chini *' : 'Min Budget *'}
            </Text>
            <TextInput
              style={[formStyles.input, { backgroundColor: colors.surface, borderColor: errors.budgetTzs ? colors.error : colors.border, color: colors.text }]}
              value={draft.budgetTzs}
              onChangeText={(budgetTzs) => onChange({ budgetTzs })}
              keyboardType="numeric"
              placeholder="15,000"
              placeholderTextColor={colors.textSecondary}
            />
            {errors.budgetTzs ? <Text style={[formStyles.fieldError, { color: colors.error }]}>{errors.budgetTzs}</Text> : null}
          </View>

          <View style={[formStyles.inputGroup, { flex: 1 }]}>
            <Text style={[formStyles.label, { color: colors.text }]}>
              {language === 'sw' ? 'Kiwango cha Juu *' : 'Max Budget *'}
            </Text>
            <TextInput
              style={[formStyles.input, { backgroundColor: colors.surface, borderColor: errors.budgetMaxTzs ? colors.error : colors.border, color: colors.text }]}
              value={draft.budgetMaxTzs}
              onChangeText={(budgetMaxTzs) => onChange({ budgetMaxTzs })}
              keyboardType="numeric"
              placeholder="35,000"
              placeholderTextColor={colors.textSecondary}
            />
            {errors.budgetMaxTzs ? <Text style={[formStyles.fieldError, { color: colors.error }]}>{errors.budgetMaxTzs}</Text> : null}
          </View>
        </View>
      )}

      {/* Open to Quotes Notice */}
      {draft.budgetType === 'OPEN_TO_QUOTES' && (
        <View style={[styles.openNotice, { backgroundColor: `${colors.primary}12`, borderColor: colors.border }]}>
          <Ionicons name="information-circle-outline" size={20} color={colors.primary} />
          <Text style={[styles.openText, { color: colors.text }]}>
            {language === 'sw'
              ? 'Wapishi watatuma makadirio yao kulingana na viungo na idadi ya watu. Utachagua ofa inayokufaa zaidi.'
              : 'Kitchens will formulate custom proposals. You review and select the best offer without preset budget constraints.'}
          </Text>
        </View>
      )}

      {/* Full Summary Card */}
      <View style={[styles.summaryCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <Text style={[styles.summaryHeader, { color: colors.text }]}>
          {language === 'sw' ? 'Muhtasari wa Ombi Lako' : 'Request Summary'}
        </Text>
        <View style={styles.summaryRow}>
          <Text style={[styles.summaryLabel, { color: colors.textSecondary }]}>{language === 'sw' ? 'Chakula:' : 'Dish:'}</Text>
          <Text style={[styles.summaryValue, { color: colors.text }]}>
            {draft.dishTitle || '—'} ({draft.servings || '2'} {language === 'sw' ? 'Watu' : 'People'})
          </Text>
        </View>
        <View style={styles.summaryRow}>
          <Text style={[styles.summaryLabel, { color: colors.textSecondary }]}>{language === 'sw' ? 'Pilipili:' : 'Spice:'}</Text>
          <Text style={[styles.summaryValue, { color: colors.text }]}>
            {draft.spiceLevel} {draft.selectedDietary.length > 0 ? `• ${draft.selectedDietary.join(', ')}` : ''}
          </Text>
        </View>
        <View style={styles.summaryRow}>
          <Text style={[styles.summaryLabel, { color: colors.textSecondary }]}>{language === 'sw' ? 'Njia & Eneo:' : 'Mode & Area:'}</Text>
          <Text style={[styles.summaryValue, { color: colors.text }]}>
            {draft.fulfillmentMode === 'PICKUP' ? (language === 'sw' ? 'Kujichukulia' : 'Pickup') : (language === 'sw' ? 'Kuletea' : 'Delivery')} • {draft.customerArea || '—'}
          </Text>
        </View>
        <View style={styles.summaryRow}>
          <Text style={[styles.summaryLabel, { color: colors.textSecondary }]}>{language === 'sw' ? 'Muda:' : 'Prep Time:'}</Text>
          <Text style={[styles.summaryValue, { color: colors.text }]}>~{draft.leadTimeHours || '4'} {language === 'sw' ? 'Saa' : 'Hours'}</Text>
        </View>
        <View style={styles.summaryRow}>
          <Text style={[styles.summaryLabel, { color: colors.textSecondary }]}>{language === 'sw' ? 'Bajeti:' : 'Budget:'}</Text>
          <Text style={[styles.summaryValue, { color: colors.primary, fontWeight: '700' }]}>
            {draft.budgetType === 'OPEN_TO_QUOTES'
              ? (language === 'sw' ? 'Subiri Ofa' : 'Open to Quotes')
              : draft.budgetType === 'RANGE'
              ? `TZS ${draft.budgetTzs || '0'} - ${draft.budgetMaxTzs || '0'}`
              : `TZS ${draft.budgetTzs || '0'}`}
          </Text>
        </View>
      </View>

      {/* Dispatch Action */}
      <Button
        title={
          isSubmitting
            ? language === 'sw' ? 'Inatuma kwa Wapishi...' : 'Dispatching to Chefs...'
            : language === 'sw' ? 'Tuma Ombi la Chakula' : 'Submit Meal Request'
        }
        variant="primary"
        size="lg"
        loading={isSubmitting}
        disabled={isSubmitting}
        onPress={onSubmit}
        style={{ marginTop: Spacing.sm }}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  openNotice: {
    flexDirection: 'row',
    padding: Spacing.md,
    borderRadius: Radii.md,
    borderWidth: 1,
    gap: Spacing.xs,
    marginVertical: Spacing.xs,
  },
  openText: {
    ...Typography.bodySmall,
    flex: 1,
    lineHeight: 18,
  },
  summaryCard: {
    borderWidth: 1,
    borderRadius: Radii.lg,
    padding: Spacing.md,
    gap: Spacing.xs,
  },
  summaryHeader: {
    ...Typography.heading3,
    fontWeight: '700',
    marginBottom: Spacing.xs,
  },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 2,
  },
  summaryLabel: {
    ...Typography.bodySmall,
  },
  summaryValue: {
    ...Typography.bodySmall,
    fontWeight: '600',
    flexShrink: 1,
    textAlign: 'right',
  },
});
