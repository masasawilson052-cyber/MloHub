import { CustomMealOccasion, BudgetType, SpiceLevel } from '../../types/domain';

export interface CustomMealDraft {
  dishTitle: string;
  occasion: CustomMealOccasion;
  description: string;
  servings: string;
  spiceLevel: SpiceLevel;
  selectedDietary: string[];
  selectedAllergens: string[];
  leadTimeHours: string;
  fulfillmentMode: 'RESTAURANT_DELIVERY' | 'PICKUP';
  customerArea: string;
  landmark: string;
  selectedSavedAddressId?: string;
  budgetType: BudgetType;
  budgetTzs: string;
  budgetMaxTzs: string;
}

export interface CustomMealFormErrors {
  dishTitle?: string;
  servings?: string;
  customerArea?: string;
  exactPhone?: string;
  budgetTzs?: string;
  budgetMaxTzs?: string;
  general?: string;
}

export const OCCASIONS: { id: CustomMealOccasion; label: string; labelSw: string }[] = [
  { id: 'PERSONAL', label: 'Personal / Daily', labelSw: 'Mlo Binafsi' },
  { id: 'FAMILY', label: 'Family Feast', labelSw: 'Sherehe ya Familia' },
  { id: 'OFFICE', label: 'Office Lunch', labelSw: 'Chakula cha Ofisi' },
  { id: 'EVENT', label: 'Formal Event', labelSw: 'Hafla Rasmi' },
];

export const BUDGET_TYPES: { id: BudgetType; label: string; labelSw: string }[] = [
  { id: 'FIXED', label: 'Fixed Price', labelSw: 'Bajeti Kamili' },
  { id: 'RANGE', label: 'Flexible Range', labelSw: 'Kiwango cha Bajeti' },
  { id: 'OPEN_TO_QUOTES', label: 'Open to Quotes', labelSw: 'Subiri Ofa za Wapishi' },
];

export const SPICE_LEVELS: { id: SpiceLevel; label: string; labelSw: string }[] = [
  { id: 'NONE', label: 'Mild / No Spice', labelSw: 'Bila Pilipili' },
  { id: 'MEDIUM', label: 'Medium Spice', labelSw: 'Pilipili ya Wastani' },
  { id: 'HOT', label: 'Hot & Spicy', labelSw: 'Pilipili Kali' },
  { id: 'EXTRA_HOT', label: 'Extra Hot', labelSw: 'Pilipili Kali Sana' },
];

export const DIETARY_OPTIONS = [
  'Halal',
  'Swahili Style',
  'Fresh Coconut',
  'Low Oil',
  'Healthy & Fresh',
  'Vegetarian',
];

export const ALLERGEN_OPTIONS = [
  'Peanuts (Karanga)',
  'Dairy (Maziwa)',
  'Seafood (Samaki/Dagaa)',
  'Eggs (Mayai)',
  'Gluten (Ngano)',
];

export const initialDraft: CustomMealDraft = {
  dishTitle: '',
  occasion: 'PERSONAL',
  description: '',
  servings: '2',
  spiceLevel: 'MEDIUM',
  selectedDietary: [],
  selectedAllergens: [],
  leadTimeHours: '4',
  fulfillmentMode: 'RESTAURANT_DELIVERY',
  customerArea: '',
  landmark: '',
  budgetType: 'FIXED',
  budgetTzs: '',
  budgetMaxTzs: '',
};
