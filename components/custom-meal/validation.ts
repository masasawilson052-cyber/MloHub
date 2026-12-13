import { CustomMealFormErrors } from './types';
import { translate } from '../../i18n/translate';
import { formatNumber } from '../../utils/format';

export const MIN_BUDGET_TZS = 5000;

export function validateStep1(
  draft: { dishTitle?: string; servings?: string },
  language: 'en' | 'sw' = 'sw'
): { isValid: boolean; errors: CustomMealFormErrors } {
  const errors: CustomMealFormErrors = {};

  if (!draft.dishTitle || !draft.dishTitle.trim()) {
    errors.dishTitle =
      translate("customer.validation.pleaseSpecifyWhatDish", language);
  }

  const servingsNum = parseInt(String(draft.servings || '').replace(/[^0-9]/g, ''), 10) || 0;
  if (servingsNum < 1) {
    errors.servings =
      translate("customer.validation.pleaseEnterNumberOf", language);
  }

  return {
    isValid: Object.keys(errors).length === 0,
    errors,
  };
}

export function validateStep2(
  draft: { customerArea?: string; exactPhone?: string },
  language: 'en' | 'sw' = 'sw'
): { isValid: boolean; errors: CustomMealFormErrors } {
  const errors: CustomMealFormErrors = {};

  if (!draft.customerArea || !draft.customerArea.trim()) {
    errors.customerArea =
      translate("customer.validation.pleaseEnterYourNeighborhood", language);
  }

  if (draft.exactPhone !== undefined && draft.exactPhone !== null) {
    const cleanPhone = String(draft.exactPhone).replace(/[^0-9]/g, '');
    if (cleanPhone.length > 0 && cleanPhone.length < 9) {
      errors.exactPhone =
        translate("customer.validation.pleaseEnterAValid", language);
    }
  }

  return {
    isValid: Object.keys(errors).length === 0,
    errors,
  };
}

export function validateStep3(
  draft: { budgetType?: string; budgetTzs?: string; budgetMaxTzs?: string },
  language: 'en' | 'sw' = 'sw'
): { isValid: boolean; errors: CustomMealFormErrors } {
  const errors: CustomMealFormErrors = {};
  const bType = draft.budgetType || 'FIXED';

  const cleanMin = String(draft.budgetTzs || '').replace(/[^0-9]/g, '');
  const minVal = parseInt(cleanMin, 10) || 0;

  const cleanMax = String(draft.budgetMaxTzs || '').replace(/[^0-9]/g, '');
  const maxVal = parseInt(cleanMax, 10) || minVal;

  if (bType === 'FIXED') {
    if (minVal < MIN_BUDGET_TZS) {
      errors.budgetTzs =
        translate("customer.validation.fixedBudgetMustBe", language, { v0: formatNumber(MIN_BUDGET_TZS) });
    }
  } else if (bType === 'RANGE') {
    if (minVal < MIN_BUDGET_TZS) {
      errors.budgetTzs =
        translate("customer.validation.minimumBudgetMustBe", language, { v0: formatNumber(MIN_BUDGET_TZS) });
    }
    if (maxVal < minVal) {
      errors.budgetMaxTzs =
        translate("customer.validation.maximumBudgetCannotBe", language);
    }
  }

  return {
    isValid: Object.keys(errors).length === 0,
    errors,
  };
}

export function validateCustomMealForm(
  draft: any,
  language: 'en' | 'sw' = 'sw'
): { isValid: boolean; errors: CustomMealFormErrors } {
  const s1 = validateStep1(draft, language);
  const s2 = validateStep2(draft, language);
  const s3 = validateStep3(draft, language);
  const errors = { ...s1.errors, ...s2.errors, ...s3.errors };
  return {
    isValid: Object.keys(errors).length === 0,
    errors,
  };
}
