import { useCallback, useEffect, useRef, useState } from 'react';
import { SettlementsRepository } from '../../../repositories/settlements.repository';
import { PayoutsRepository } from '../../../repositories/payouts.repository';
import { AdminFinanceRepository } from '../../../repositories/adminFinance.repository';
import type { MerchantSettlement, MerchantSettlementItem, MerchantPayout, MerchantPayoutDestination } from '../../../types/domain';
import type { AdminFinanceSummary } from '../../../types/admin';

export function createReleaseKeySession() {
  let currentKey: string | null = null;
  return {
    open(settlementId: string) {
      currentKey = `payout_${settlementId}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      return currentKey;
    },
    getOrCreate(settlementId: string) {
      if (!currentKey) {
        currentKey = `payout_${settlementId}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      }
      return currentKey;
    },
    clear() {
      currentKey = null;
    },
  };
}

export interface PayoutLimitsState {
  maxSinglePayoutTzs: number;
  maxDailyPayoutTzs: number;
  todayReleasedTzs: number;
  remainingDailyTzs: number;
}

export function useSettlementsPayouts(activeTab: 'SETTLEMENTS' | 'PAYOUTS', statusFilter: string, searchQuery: string) {
  const [settlements, setSettlements] = useState<MerchantSettlement[]>([]);
  const [payouts, setPayouts] = useState<MerchantPayout[]>([]);
  const [financeSummary, setFinanceSummary] = useState<AdminFinanceSummary | null>(null);
  const [limits, setLimits] = useState<PayoutLimitsState | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const [detailData, setDetailData] = useState<{ settlement: MerchantSettlement; items: MerchantSettlementItem[] } | null>(null);
  const [holdTarget, setHoldTarget] = useState<MerchantSettlement | null>(null);
  const [releaseTarget, setReleaseTarget] = useState<{ settlement: MerchantSettlement; destinations: MerchantPayoutDestination[] } | null>(null);
  const [retryTarget, setRetryTarget] = useState<MerchantPayout | null>(null);
  const releaseKeySessionRef = useRef(createReleaseKeySession());

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [summary, lim] = await Promise.all([
        AdminFinanceRepository.getSummary().catch(() => null),
        PayoutsRepository.getPayoutLimits().catch(() => null),
      ]);
      if (summary) setFinanceSummary(summary);
      if (lim) setLimits(lim);

      if (activeTab === 'SETTLEMENTS') {
        const res = await SettlementsRepository.listAdminPage({
          page: 1,
          pageSize: 50,
          status: statusFilter !== 'ALL' ? statusFilter : undefined,
          search: searchQuery.trim() || undefined,
        });
        setSettlements(res.items);
      } else {
        const res = await PayoutsRepository.listAdminPage({
          page: 1,
          pageSize: 50,
          status: statusFilter !== 'ALL' ? statusFilter : undefined,
          search: searchQuery.trim() || undefined,
        });
        setPayouts(res.items);
      }
      setSelectedIds([]);
    } catch (e: any) {
      setError(e?.message || 'Failed to load settlements & payouts.');
    } finally {
      setLoading(false);
    }
  }, [activeTab, statusFilter, searchQuery]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const inspectSettlement = async (settlement: MerchantSettlement) => {
    setError(null);
    const data = await SettlementsRepository.getSettlementWithItems(settlement.id);
    if (!data) {
      setError('Failed to load settlement line items.');
      return;
    }
    setDetailData(data);
  };

  const approveSingle = async (settlement: MerchantSettlement) => {
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await SettlementsRepository.approveSettlement(settlement.id);
      if (!res.success) throw new Error(res.error || 'Approval failed.');
      setFeedback(`Approved ${settlement.reference}. A different admin must now release it.`);
      await loadData();
    } catch (e: any) {
      setError(e?.message || 'Approval failed.');
    } finally {
      setBusy(false);
    }
  };

  const bulkApprove = async (ids: string[]) => {
    if (ids.length === 0) return;
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await SettlementsRepository.bulkApproveSettlements(ids);
      setFeedback(`Bulk approve: ${res.succeeded} approved, ${res.failed} failed.`);
      if (res.failed > 0) {
        const firstErr = res.results.find((r) => !r.success)?.error;
        if (firstErr) setError(firstErr);
      }
      await loadData();
    } catch (e: any) {
      setError(e?.message || 'Bulk approve failed.');
    } finally {
      setBusy(false);
    }
  };

  const bulkRelease = async (ids: string[]) => {
    if (ids.length === 0) return;
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await PayoutsRepository.bulkReleasePayouts(ids);
      setFeedback(`Bulk release: ${res.succeeded} released, ${res.failed} refused.`);
      if (res.failed > 0) {
        const firstErr = res.results.find((r) => !r.success)?.error;
        if (firstErr) setError(firstErr);
      }
      await loadData();
    } catch (e: any) {
      setError(e?.message || 'Bulk release failed.');
    } finally {
      setBusy(false);
    }
  };

  const openReleaseModal = async (settlement: MerchantSettlement) => {
    setError(null);
    releaseKeySessionRef.current.open(settlement.id);
    try {
      const dests = await PayoutsRepository.listDestinations(settlement.restaurantId);
      setReleaseTarget({ settlement, destinations: dests });
    } catch (e: any) {
      setError(e?.message || 'Failed to load payout destinations.');
    }
  };

  const releaseSingle = async (settlementId: string, destinationId: string) => {
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await PayoutsRepository.executePayout({
        settlementId,
        destinationId,
        idempotencyKey: releaseKeySessionRef.current.getOrCreate(settlementId),
      });
      if (!res.success) throw new Error(res.error || 'Payout release refused.');
      releaseKeySessionRef.current.clear();
      setReleaseTarget(null);
      setFeedback('Payout released and queued for provider disbursement.');
      await loadData();
    } catch (e: any) {
      setError(e?.message || 'Payout release refused.');
    } finally {
      setBusy(false);
    }
  };

  const submitHold = async (settlement: MerchantSettlement, reason: string) => {
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      const hold = settlement.status !== 'ON_HOLD';
      const res = await SettlementsRepository.setHold(settlement.id, hold, reason);
      if (!res.success) throw new Error(res.error || 'Hold update failed.');
      setHoldTarget(null);
      setFeedback(hold ? 'Settlement placed on hold.' : 'Settlement released from hold.');
      await loadData();
    } catch (e: any) {
      setError(e?.message || 'Hold update failed.');
    } finally {
      setBusy(false);
    }
  };

  const submitRetry = async (payout: MerchantPayout, reason: string) => {
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await PayoutsRepository.retryPayout(payout.id, reason);
      if (!res.success) throw new Error(res.error || 'Retry failed.');
      setRetryTarget(null);
      setFeedback('Payout reset to QUEUED for worker execution.');
      await loadData();
    } catch (e: any) {
      setError(e?.message || 'Retry failed.');
    } finally {
      setBusy(false);
    }
  };

  return {
    settlements,
    payouts,
    financeSummary,
    limits,
    loading,
    busy,
    error,
    feedback,
    selectedIds,
    detailData,
    holdTarget,
    releaseTarget,
    retryTarget,
    setDetailData,
    setHoldTarget,
    setReleaseTarget,
    setRetryTarget,
    loadData,
    toggleSelect,
    inspectSettlement,
    approveSingle,
    bulkApprove,
    bulkRelease,
    openReleaseModal,
    releaseSingle,
    submitHold,
    submitRetry,
  };
}
