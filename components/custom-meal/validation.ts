import { CustomMealFormErrors } from './types';

export const MIN_BUDGET_TZS = 5000;

export function validateStep1(
  draft: { dishTitle?: string; servings?: string },
  language: 'en' | 'sw' = 'sw'
): { isValid: boolean; errors: CustomMealFormErrors } {
  const errors: CustomMealFormErrors = {};

  if (!draft.dishTitle || !draft.dishTitle.trim()) {
    errors.dishTitle =
      language === 'sw'
        ? 'Tafadhali taja chakula unachotaka kuandaliwa.'
        : 'Please specify what dish you would like prepared.';
  }

  const servingsNum = parseInt(String(draft.servings || '').replace(/[^0-9]/g, ''), 10) || 0;
  if (servingsNum < 1) {
    errors.servings =
      language === 'sw'
        ? 'Tafadhali ingiza idadi ya watu (angalau 1).'
        : 'Please enter number of servings (at least 1).';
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
      language === 'sw'
        ? 'Tafadhali ingiza eneo lako (mf. Mikocheni B, Mtaa wa Chuo).'
        : 'Please enter your neighborhood area (e.g. Mikocheni B, Mtaa wa Chuo).';
  }

  if (draft.exactPhone !== undefined && draft.exactPhone !== null) {
    const cleanPhone = String(draft.exactPhone).replace(/[^0-9]/g, '');
    if (cleanPhone.length > 0 && cleanPhone.length < 9) {
      errors.exactPhone =
        language === 'sw'
          ? 'Tafadhali weka namba sahihi ya simu.'
          : 'Please enter a valid phone number.';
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
        language === 'sw'
          ? `Bajeti ya kudumu lazima iwe angalau TZS ${MIN_BUDGET_TZS.toLocaleString()}.`
          : `Fixed budget must be at least TZS ${MIN_BUDGET_TZS.toLocaleString()}.`;
    }
  } else if (bType === 'RANGE') {
    if (minVal < MIN_BUDGET_TZS) {
      errors.budgetTzs =
        language === 'sw'
          ? `Kiwango cha chini lazima kiwe angalau TZS ${MIN_BUDGET_TZS.toLocaleString()}.`
          : `Minimum budget must be at least TZS ${MIN_BUDGET_TZS.toLocaleString()}.`;
    }
    if (maxVal < minVal) {
      errors.budgetMaxTzs =
        language === 'sw'
          ? 'Kiwango cha juu hakiwezi kuwa chini ya kiwango cha chini.'
          : 'Maximum budget cannot be less than minimum budget.';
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
