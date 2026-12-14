import { supabase } from '../lib/supabase';
import type { ReconciliationStatementRow } from '../utils/payoutBatchCsv';

export interface MoneyOutQueueItem {
  item_type: 'MERCHANT_PAYOUT' | 'CUSTOMER_REFUND';
  source_id: string;
  recipient_name: string;
  amount_tzs: number;
  status: string;
  destination: string;
  provider: string;
  approved_by: string | null;
  created_at: string;
  age_hours: number;
}

export interface ManualPayoutBatchItem {
  id: string;
  item_type: 'MERCHANT_PAYOUT' | 'CUSTOMER_REFUND';
  recipient_name: string;
  provider: string;
  masked_destination: string;
  amount_tzs: number;
  status: string;
  provider_reference: string | null;
  proof_storage_path: string | null;
  recorded_by: string | null;
  confirmed_by: string | null;
}

export interface ManualPayoutBatch {
  id: string;
  batch_code: string;
  status: string;
  total_amount_tzs: number;
  item_count: number;
  prepared_by: string | null;
  approved_by: string | null;
  exported_at: string | null;
  created_at: string;
  items: ManualPayoutBatchItem[];
}

export interface MoneyOutQueueResponse {
  payout_mode: 'MANUAL' | 'API';
  selcom_payout_contract_verified: boolean;
  payouts_paused_for_reconciliation: boolean;
  payouts_paused_reason: string | null;
  pending_queue: MoneyOutQueueItem[];
  recent_batches: ManualPayoutBatch[];
}

export const moneyOutRepository = {
  async getQueue(status = 'ALL', limit = 100): Promise<MoneyOutQueueResponse> {
    const { data, error } = await supabase.rpc('get_admin_money_out_queue', {
      p_status: status,
      p_limit: limit,
    });
    if (error) throw error;
    return data as MoneyOutQueueResponse;
  },

  async createBatch(settlementIds: string[], refundIds: string[], notes?: string) {
    const { data, error } = await supabase.rpc('create_manual_payout_batch_secure', {
      p_settlement_ids: settlementIds.length ? settlementIds : null,
      p_refund_ids: refundIds.length ? refundIds : null,
      p_notes: notes || null,
    });
    if (error) throw error;
    return data;
  },

  async approveBatch(batchId: string) {
    const { data, error } = await supabase.rpc('approve_manual_payout_batch_secure', {
      p_batch_id: batchId,
    });
    if (error) throw error;
    return data;
  },

  async exportBatchCsv(batchId: string): Promise<string> {
    const { data: sessionData } = await supabase.auth.getSession();
    const token = sessionData?.session?.access_token;
    if (!token) throw new Error('Not authenticated');

    const baseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL || '';
    const res = await fetch(`${baseUrl}/functions/v1/export-payout-batch-csv`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ batchId }),
    });
    if (!res.ok) {
      const errBody = await res.json().catch(() => ({}));
      throw new Error(errBody.message || `Export failed (${res.status})`);
    }
    return res.text();
  },

  async recordReference(batchItemId: string, providerReference: string, proofStoragePath: string) {
    const { data, error } = await supabase.rpc('record_manual_payout_reference_secure', {
      p_batch_item_id: batchItemId,
      p_provider_reference: providerReference,
      p_proof_storage_path: proofStoragePath,
    });
    if (error) throw error;
    return data;
  },

  async confirmItem(batchItemId: string) {
    const { data, error } = await supabase.rpc('confirm_manual_payout_item_secure', {
      p_batch_item_id: batchItemId,
    });
    if (error) throw error;
    return data;
  },

  async markItemFailed(batchItemId: string, reason: string) {
    const { data, error } = await supabase.rpc('mark_manual_payout_item_failed_secure', {
      p_batch_item_id: batchItemId,
      p_reason: reason,
    });
    if (error) throw error;
    return data;
  },

  async importReconciliationCsv(provider: string, rows: ReconciliationStatementRow[]) {
    const { data, error } = await supabase.rpc('import_payout_reconciliation_csv_secure', {
      p_provider: provider,
      p_rows: rows,
    });
    if (error) throw error;
    return data;
  },

  async unpauseAfterReconciliation(reason: string) {
    const { data, error } = await supabase.rpc('admin_unpause_payouts_after_reconciliation_secure', {
      p_reason: reason,
    });
    if (error) throw error;
    return data;
  },

  async requestModeSwitch(toMode: 'MANUAL' | 'API', reason: string) {
    const { data, error } = await supabase.rpc('request_payout_mode_switch_secure', {
      p_to_mode: toMode,
      p_reason: reason,
    });
    if (error) throw error;
    return data;
  },

  async getSignedProofUrl(storagePath: string): Promise<string> {
    const { data, error } = await supabase.storage
      .from('payout-proofs')
      .createSignedUrl(storagePath, 300);
    if (error || !data?.signedUrl) throw error || new Error('Could not generate signed URL');
    return data.signedUrl;
  },
};
