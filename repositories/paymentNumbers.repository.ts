import { supabase, isSupabaseConfigured } from '../lib/supabase';

export type MobileMoneyDbMethod = 'M_PESA' | 'AIRTEL_MONEY' | 'MIXX_BY_YAS' | 'HALOPESA';

export interface SavedPaymentNumber {
  id: string;
  method: MobileMoneyDbMethod;
  msisdn: string;
  masked: string;
  label?: string;
  isDefault: boolean;
  lastUsedAt?: string;
  createdAt: string;
}

export function normalizePaymentMethodCode(code: string | undefined): MobileMoneyDbMethod | null {
  const upper = String(code || '').toUpperCase();
  if (upper === 'MPESA' || upper === 'M_PESA' || upper === 'VODACOM') return 'M_PESA';
  if (upper === 'AIRTEL' || upper === 'AIRTEL_MONEY') return 'AIRTEL_MONEY';
  if (upper === 'TIGO' || upper === 'TIGOPESA' || upper === 'MIXX' || upper === 'MIXX_BY_YAS') {
    return 'MIXX_BY_YAS';
  }
  if (upper === 'HALO' || upper === 'HALOPESA') return 'HALOPESA';
  return null;
}

export function mapPaymentNumberRow(row: any): SavedPaymentNumber {
  return {
    id: String(row.id),
    method: row.method as MobileMoneyDbMethod,
    msisdn: String(row.msisdn || ''),
    masked: String(row.masked || row.msisdn || ''),
    label: row.label || undefined,
    isDefault: Boolean(row.is_default),
    lastUsedAt: row.last_used_at || undefined,
    createdAt: String(row.created_at || ''),
  };
}

export function pickCheckoutPaymentNumber(params: {
  savedNumbers: SavedPaymentNumber[];
  selectedMethod: string;
  lastPaymentPhone?: string;
  profilePhone?: string;
}): { phone: string; usedLastTime: boolean; fromSavedDefault: boolean } {
  const target = normalizePaymentMethodCode(params.selectedMethod);
  if (target && params.savedNumbers.length > 0) {
    const exactDefault = params.savedNumbers.find(
      (n) => n.method === target && n.isDefault
    );
    if (exactDefault) {
      return {
        phone: exactDefault.msisdn,
        usedLastTime: Boolean(exactDefault.lastUsedAt),
        fromSavedDefault: true,
      };
    }
    const anyForMethod = params.savedNumbers.find((n) => n.method === target);
    if (anyForMethod) {
      return {
        phone: anyForMethod.msisdn,
        usedLastTime: Boolean(anyForMethod.lastUsedAt),
        fromSavedDefault: false,
      };
    }
  }
  if (params.lastPaymentPhone) {
    return { phone: params.lastPaymentPhone, usedLastTime: true, fromSavedDefault: false };
  }
  return { phone: params.profilePhone || '', usedLastTime: false, fromSavedDefault: false };
}

export const PaymentNumbersRepository = {
  async list(): Promise<SavedPaymentNumber[]> {
    if (!isSupabaseConfigured()) return [];
    const { data, error } = await supabase.rpc('get_my_payment_numbers');
    if (error || !Array.isArray(data)) return [];
    return data.map(mapPaymentNumberRow);
  },

  async add(
    method: MobileMoneyDbMethod,
    msisdn: string,
    makeDefault: boolean = false,
    label?: string
  ): Promise<SavedPaymentNumber> {
    const { data, error } = await supabase.rpc('add_my_payment_number', {
      p_method: method,
      p_msisdn: msisdn,
      p_make_default: makeDefault,
      p_label: label ?? null,
    });
    if (error) throw new Error(error.message);
    return mapPaymentNumberRow(data);
  },

  async setDefault(id: string): Promise<SavedPaymentNumber> {
    const { data, error } = await supabase.rpc('set_default_payment_number', { p_id: id });
    if (error) throw new Error(error.message);
    return mapPaymentNumberRow(data);
  },

  async remove(id: string): Promise<void> {
    const { error } = await supabase.rpc('remove_my_payment_number', { p_id: id });
    if (error) throw new Error(error.message);
  },
};
