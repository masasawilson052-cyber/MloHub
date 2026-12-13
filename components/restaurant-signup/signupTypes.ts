import {
  RestaurantBusinessType,
  RestaurantServiceOffering,
  VerificationDocumentType,
  RestaurantVerificationDocument,
  StoreEvidenceKind,
  RestaurantStoreEvidence,
} from '../../types/domain';

export type SignupStep = 1 | 2 | 3 | 4;
export type DocumentRequirementStage = 'SUBMIT' | 'GO_LIVE' | 'FIRST_PAYOUT' | 'OPTIONAL';
export type DocumentRequirementMap = Partial<Record<string, DocumentRequirementStage>>;

export interface SignupDraftState {
  applicationId: string | null;
  status: string;
  ownerName: string;
  ownerPhone: string;
  phoneVerifiedAt: string | null;
  ownerEmail: string;
  businessName: string;
  businessType: RestaurantBusinessType;
  cuisineType: string;
  serviceOfferings: RestaurantServiceOffering[];
  latitude: number | null;
  longitude: number | null;
  neighborhood: string;
  address: string;
  landmark: string;
  region: string;
  district: string;
  ward: string;
  uploadDocsLater: boolean;
  rejectionReason?: string;
}

export type DocUploadState = 'IDLE' | 'UPLOADING' | 'UPLOADED' | 'FAILED';

export interface DocSlotStatus {
  state: DocUploadState;
  doc?: RestaurantVerificationDocument;
  fileName?: string;
  error?: string;
}

export type RequiredDocType = 'BUSINESS_LICENSE' | 'TIN_DOCUMENT' | 'FOOD_OPERATION_DOCUMENT';

export const REQUIRED_SIGNUP_DOCS: {
  type: RequiredDocType;
  titleKey: 'signupDocLicenceTitle' | 'signupDocTinTitle' | 'signupDocFoodTitle';
  whereKey: 'signupDocLicenceWhere' | 'signupDocTinWhere' | 'signupDocFoodWhere';
  icon: 'document-text-outline' | 'receipt-outline' | 'shield-checkmark-outline';
}[] = [
  {
    type: 'BUSINESS_LICENSE',
    titleKey: 'signupDocLicenceTitle',
    whereKey: 'signupDocLicenceWhere',
    icon: 'document-text-outline',
  },
  {
    type: 'TIN_DOCUMENT',
    titleKey: 'signupDocTinTitle',
    whereKey: 'signupDocTinWhere',
    icon: 'receipt-outline',
  },
  {
    type: 'FOOD_OPERATION_DOCUMENT',
    titleKey: 'signupDocFoodTitle',
    whereKey: 'signupDocFoodWhere',
    icon: 'shield-checkmark-outline',
  },
];

export const BUSINESS_TYPE_OPTIONS: {
  id: RestaurantBusinessType;
  labelKey:
    | 'signupTypeMamaLishe'
    | 'signupTypeRestaurant'
    | 'signupTypeCafe'
    | 'signupTypeFastFood'
    | 'signupTypeBakery';
  icon: string;
}[] = [
  { id: 'MAMA_LISHE', labelKey: 'signupTypeMamaLishe', icon: 'flame-outline' },
  { id: 'RESTAURANT', labelKey: 'signupTypeRestaurant', icon: 'restaurant-outline' },
  { id: 'CAFE', labelKey: 'signupTypeCafe', icon: 'cafe-outline' },
  { id: 'FAST_FOOD', labelKey: 'signupTypeFastFood', icon: 'fast-food-outline' },
  { id: 'BAKERY', labelKey: 'signupTypeBakery', icon: 'nutrition-outline' },
];

export const CUISINE_PRESETS = [
  'Swahili',
  'Wali & Maharage',
  'Pilau & Biryani',
  'Nyama Choma',
  'Mishkaki & Chips',
  'Mchemsho & Supu',
  'Chai & Vitafunwa',
  'Bakery',
];

export const SERVICE_OFFERING_OPTIONS: {
  id: RestaurantServiceOffering;
  labelKey: 'signupOfferDelivery' | 'signupOfferPickup' | 'signupOfferDineIn';
  icon: 'bicycle-outline' | 'bag-handle-outline' | 'restaurant-outline';
}[] = [
  { id: 'DELIVERY', labelKey: 'signupOfferDelivery', icon: 'bicycle-outline' },
  { id: 'PICKUP', labelKey: 'signupOfferPickup', icon: 'bag-handle-outline' },
  { id: 'DINE_IN', labelKey: 'signupOfferDineIn', icon: 'restaurant-outline' },
];

export const INITIAL_SIGNUP_DRAFT: SignupDraftState = {
  applicationId: null,
  status: 'DRAFT',
  ownerName: '',
  ownerPhone: '',
  phoneVerifiedAt: null,
  ownerEmail: '',
  businessName: '',
  businessType: 'MAMA_LISHE',
  cuisineType: '',
  serviceOfferings: ['DELIVERY', 'PICKUP'],
  latitude: null,
  longitude: null,
  neighborhood: '',
  address: '',
  landmark: '',
  region: 'Dar es Salaam',
  district: '',
  ward: '',
  uploadDocsLater: false,
};

export type SignupDocMap = Record<RequiredDocType, DocSlotStatus>;

export const EMPTY_DOC_MAP: SignupDocMap = {
  BUSINESS_LICENSE: { state: 'IDLE' },
  TIN_DOCUMENT: { state: 'IDLE' },
  FOOD_OPERATION_DOCUMENT: { state: 'IDLE' },
};

export interface StoreEvidenceSlotStatus {
  state: DocUploadState;
  progress?: number;
  evidence?: RestaurantStoreEvidence;
  fileName?: string;
  error?: string;
}

export type StoreEvidenceSlotMap = Record<StoreEvidenceKind, StoreEvidenceSlotStatus>;

export const EMPTY_EVIDENCE_MAP: StoreEvidenceSlotMap = {
  STOREFRONT: { state: 'IDLE' },
  KITCHEN: { state: 'IDLE' },
  VIDEO: { state: 'IDLE' },
};

export const STORE_EVIDENCE_SPECS: {
  kind: StoreEvidenceKind;
  required: boolean;
  titleKey: 'signupEvidenceStorefrontTitle' | 'signupEvidenceKitchenTitle' | 'signupEvidenceVideoTitle';
  descKey: 'signupEvidenceStorefrontDesc' | 'signupEvidenceKitchenDesc' | 'signupEvidenceVideoDesc';
  icon: 'storefront-outline' | 'flame-outline' | 'videocam-outline';
}[] = [
  {
    kind: 'STOREFRONT',
    required: true,
    titleKey: 'signupEvidenceStorefrontTitle',
    descKey: 'signupEvidenceStorefrontDesc',
    icon: 'storefront-outline',
  },
  {
    kind: 'KITCHEN',
    required: true,
    titleKey: 'signupEvidenceKitchenTitle',
    descKey: 'signupEvidenceKitchenDesc',
    icon: 'flame-outline',
  },
  {
    kind: 'VIDEO',
    required: false,
    titleKey: 'signupEvidenceVideoTitle',
    descKey: 'signupEvidenceVideoDesc',
    icon: 'videocam-outline',
  },
];

export type VerificationDocTypeGuard = VerificationDocumentType;
