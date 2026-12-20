import { supabase } from '../lib/supabase';
import {
  MERCHANT_AGREEMENT_VERSION,
  PRIVACY_POLICY_VERSION,
  TERMS_VERSION,
} from '../constants/legalDocs';

export type LegalDocumentKind = 'CUSTOMER_TERMS' | 'PRIVACY_POLICY' | 'MERCHANT_AGREEMENT';

export interface LegalAcceptanceStatus {
  customer_terms_version: string | null;
  customer_terms_accepted: boolean;
  privacy_policy_version: string | null;
  privacy_policy_accepted: boolean;
  merchant_agreement_version: string | null;
  merchant_agreement_accepted: boolean;
  merchant_needs_reaccept: boolean;
  merchant_in_grace_period: boolean;
  merchant_grace_until: string | null;
}

export const LegalConsentRepository = {
  async acceptDocument(params: {
    kind: LegalDocumentKind;
    version: string;
    language: 'en' | 'sw';
    restaurantId?: string | null;
    appVersion?: string | null;
  }): Promise<{ success: boolean; acceptance_id: string }> {
    const { data, error } = await supabase.rpc('accept_legal_document_secure', {
      p_kind: params.kind,
      p_version: params.version,
      p_language: params.language,
      p_restaurant_id: params.restaurantId ?? null,
      p_app_version: params.appVersion ?? null,
      p_ip_hash: null,
    });
    if (error) throw error;
    return data as { success: boolean; acceptance_id: string };
  },

  async acceptCustomerSignupTerms(language: 'en' | 'sw', appVersion?: string | null): Promise<void> {
    await this.acceptDocument({
      kind: 'CUSTOMER_TERMS',
      version: TERMS_VERSION,
      language,
      appVersion,
    });
    await this.acceptDocument({
      kind: 'PRIVACY_POLICY',
      version: PRIVACY_POLICY_VERSION,
      language,
      appVersion,
    });
  },

  async acceptMerchantAgreement(
    restaurantId: string,
    language: 'en' | 'sw',
    version = MERCHANT_AGREEMENT_VERSION,
    appVersion?: string | null
  ): Promise<void> {
    await this.acceptDocument({
      kind: 'MERCHANT_AGREEMENT',
      version,
      language,
      restaurantId,
      appVersion,
    });
  },

  async getAcceptanceStatus(
    restaurantId?: string | null,
    language: 'en' | 'sw' = 'en'
  ): Promise<LegalAcceptanceStatus> {
    const { data, error } = await supabase.rpc('get_legal_acceptance_status_secure', {
      p_restaurant_id: restaurantId ?? null,
      p_language: language,
    });
    if (error) throw error;
    return data as LegalAcceptanceStatus;
  },

  async exportMyData(): Promise<Record<string, unknown>> {
    const { data, error } = await supabase.rpc('export_my_data_secure');
    if (error) throw error;
    return (data || {}) as Record<string, unknown>;
  },
};
