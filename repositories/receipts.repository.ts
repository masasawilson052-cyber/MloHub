import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '../lib/supabase';
import { CustomerReceiptRecord } from '../utils/receiptHtml';

const STORAGE_KEY = 'mlohub:last_payment_pref';

export interface SavedPaymentPreference {
  method: string | null;
  phone: string | null;
}

export interface CustomerPaymentHistoryItem {
  id: string;
  order_id: string | null;
  restaurant_id: string | null;
  restaurant_name: string | null;
  amount_tzs: number;
  payment_method: string;
  method_code: string | null;
  status: string;
  provider: string | null;
  provider_reference: string | null;
  masked_phone: string | null;
  failure_reason: string | null;
  created_at: string;
  paid_at: string | null;
  receipt_number: string | null;
}

export interface CustomerRefundHistoryItem {
  id: string;
  order_id: string | null;
  payment_id: string | null;
  restaurant_name: string | null;
  amount_tzs: number;
  status: string;
  reason_code: string | null;
  requested_at: string;
  approved_at: string | null;
  sent_to_provider_at: string | null;
  confirmed_by_provider_at: string | null;
  provider_refund_reference: string | null;
  expected_arrival_hours: number | null;
  masked_phone: string | null;
  payment_method: string | null;
}

export interface CustomerPaymentsHistoryPayload {
  payments: CustomerPaymentHistoryItem[];
  refunds: CustomerRefundHistoryItem[];
  receipts: CustomerReceiptRecord[];
}

export const ReceiptsRepository = {
  async getReceipt(params: { orderId?: string | null; paymentId?: string | null }): Promise<CustomerReceiptRecord | null> {
    const { data, error } = await supabase.rpc('get_customer_receipt', {
      p_order_id: params.orderId ?? null,
      p_payment_id: params.paymentId ?? null,
    });
    if (error) throw error;
    if (!data?.found) return null;
    return data.receipt as CustomerReceiptRecord;
  },

  async getPaymentsHistory(filter = 'ALL', limit = 50, offset = 0): Promise<CustomerPaymentsHistoryPayload> {
    const { data, error } = await supabase.rpc('get_customer_payments_history', {
      p_filter: filter,
      p_limit: limit,
      p_offset: offset,
    });
    if (error) throw error;
    return (data || { payments: [], refunds: [], receipts: [] }) as CustomerPaymentsHistoryPayload;
  },

  async savePaymentPreference(method: string, phone: string): Promise<void> {
    try {
      await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify({ method, phone }));
    } catch {
      // Non-fatal on restricted storage
    }
    try {
      await supabase.rpc('save_customer_payment_preference_secure', {
        p_method: method,
        p_phone: phone,
      });
    } catch {
      // Non-fatal if offline
    }
  },

  async loadLocalPreference(): Promise<SavedPaymentPreference> {
    try {
      const raw = await AsyncStorage.getItem(STORAGE_KEY);
      if (!raw) return { method: null, phone: null };
      const parsed = JSON.parse(raw) as Partial<SavedPaymentPreference>;
      return { method: parsed.method ?? null, phone: parsed.phone ?? null };
    } catch {
      return { method: null, phone: null };
    }
  },
};
