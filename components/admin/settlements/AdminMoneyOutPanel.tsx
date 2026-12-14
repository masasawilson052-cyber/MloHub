import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, ActivityIndicator, Platform } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../../context/ThemeContext';
import { useThemedStyles } from '../../../hooks/useThemedStyles';
import { useToast } from '../../../context/ToastContext';
import { formatTzs } from '../../../config/platformFees';
import { translate } from '../../../i18n/translate';
import { moneyOutRepository, MoneyOutQueueResponse } from '../../../repositories/moneyOut.repository';
import { mapPayoutErrorToI18nKey, parseReconciliationStatementCsv } from '../../../utils/payoutBatchCsv';
import { createAdminMoneyOutStyles } from './AdminMoneyOutStyles';
import { AdminMoneyOutBatches } from './AdminMoneyOutBatches';

interface AdminMoneyOutPanelProps {
  currentUserId?: string;
  language?: 'en' | 'sw';
}

export const AdminMoneyOutPanel: React.FC<AdminMoneyOutPanelProps> = ({
  currentUserId,
  language = 'en',
}) => {
  const { colors } = useTheme();
  const styles = useThemedStyles(createAdminMoneyOutStyles);
  const { showToast } = useToast();

  const [data, setData] = useState<MoneyOutQueueResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [selectedSettleIds, setSelectedSettleIds] = useState<string[]>([]);
  const [selectedRefundIds, setSelectedRefundIds] = useState<string[]>([]);

  const [recordingItemId, setRecordingItemId] = useState<string | null>(null);
  const [providerRef, setProviderRef] = useState('');
  const [proofPath, setProofPath] = useState('');
  const [failingItemId, setFailingItemId] = useState<string | null>(null);
  const [failReason, setFailReason] = useState('');
  const [reconcileCsv, setReconcileCsv] = useState('');
  const [unpauseReason, setUnpauseReason] = useState('');

  const loadQueue = useCallback(async () => {
    setLoading(true);
    try {
      setData(await moneyOutRepository.getQueue('ALL', 100));
    } catch (err: unknown) {
      const raw = err instanceof Error ? err.message : '';
      const mappedKey = raw ? mapPayoutErrorToI18nKey(raw) : null;
      showToast(mappedKey ? translate(mappedKey, language) : raw || translate('common.error', language), 'error');
    } finally {
      setLoading(false);
    }
  }, [language, showToast]);

  useEffect(() => {
    loadQueue();
  }, [loadQueue]);

  const toggleSelect = (type: 'MERCHANT_PAYOUT' | 'CUSTOMER_REFUND', id: string) => {
    const setter = type === 'MERCHANT_PAYOUT' ? setSelectedSettleIds : setSelectedRefundIds;
    setter((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const runAction = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
      await loadQueue();
    } catch (err: unknown) {
      const raw = err instanceof Error ? err.message : '';
      const mappedKey = raw ? mapPayoutErrorToI18nKey(raw) : null;
      showToast(mappedKey ? translate(mappedKey, language) : raw || translate('common.error', language), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handlePrepareBatch = () =>
    runAction(async () => {
      await moneyOutRepository.createBatch(selectedSettleIds, selectedRefundIds);
      setSelectedSettleIds([]);
      setSelectedRefundIds([]);
      showToast(translate('admin.moneyOut.actionSaved', language), 'success');
    });

  const handleExportCsv = (batchId: string, batchCode: string) =>
    runAction(async () => {
      const csv = await moneyOutRepository.exportBatchCsv(batchId);
      const lineCount = Math.max(0, csv.trim().split('\n').length - 1);
      if (Platform.OS === 'web' && typeof document !== 'undefined') {
        const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `${batchCode}.csv`;
        link.click();
        URL.revokeObjectURL(url);
      }
      showToast(translate('admin.moneyOut.csvExported', language, { count: lineCount }), 'success');
    });

  const handleSaveRef = () => {
    if (!recordingItemId) return;
    runAction(async () => {
      await moneyOutRepository.recordReference(recordingItemId, providerRef, proofPath);
      setRecordingItemId(null);
      setProviderRef('');
      setProofPath('');
      showToast(translate('admin.moneyOut.actionSaved', language), 'success');
    });
  };

  const handleMarkFailed = () => {
    if (!failingItemId) return;
    runAction(async () => {
      await moneyOutRepository.markItemFailed(failingItemId, failReason);
      setFailingItemId(null);
      setFailReason('');
      showToast(translate('admin.moneyOut.actionSaved', language), 'success');
    });
  };

  const handleRunReconcile = () =>
    runAction(async () => {
      const rows = parseReconciliationStatementCsv(reconcileCsv);
      const res = await moneyOutRepository.importReconciliationCsv('SELCOM', rows);
      setReconcileCsv('');
      showToast(
        translate('admin.moneyOut.reconcileDone', language, {
          matched: res?.matched ?? 0,
          mismatched: res?.mismatched ?? 0,
          ignored: res?.ignored_unrelated ?? 0,
        }),
        res?.mismatched > 0 ? 'error' : 'success'
      );
    });

  if (loading || !data) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  const totalSelected = selectedSettleIds.length + selectedRefundIds.length;

  return (
    <View style={styles.container}>
      <View style={styles.headerRow}>
        <Text style={styles.sectionTitle}>{translate('admin.moneyOut.title', language)}</Text>
        <View style={styles.badge}>
          <Text style={styles.badgeText}>
            {translate('admin.moneyOut.modeLabel', language, { mode: data.payout_mode })}
          </Text>
        </View>
      </View>

      {data.payouts_paused_for_reconciliation ? (
        <View style={styles.pausedBanner}>
          <Text style={styles.pausedText}>
            {translate('admin.moneyOut.pausedBanner', language, { reason: data.payouts_paused_reason || '' })}
          </Text>
          <TextInput
            style={styles.input}
            placeholder={translate('admin.moneyOut.reasonPlaceholder', language)}
            placeholderTextColor={colors.textMuted}
            value={unpauseReason}
            onChangeText={setUnpauseReason}
          />
          <TouchableOpacity
            style={styles.primaryBtn}
            disabled={busy}
            onPress={() =>
              runAction(async () => {
                await moneyOutRepository.unpauseAfterReconciliation(unpauseReason);
                setUnpauseReason('');
                showToast(translate('admin.moneyOut.actionSaved', language), 'success');
              })
            }
          >
            <Text style={styles.primaryBtnText}>{translate('admin.moneyOut.unpause', language)}</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      <View style={styles.card}>
        <View style={styles.headerRow}>
          <Text style={styles.sectionTitle}>
            {translate('admin.moneyOut.pendingQueue', language, { count: data.pending_queue.length })}
          </Text>
          {totalSelected > 0 ? (
            <TouchableOpacity style={styles.primaryBtn} disabled={busy} onPress={handlePrepareBatch}>
              <Text style={styles.primaryBtnText}>
                {translate('admin.moneyOut.prepareBatch', language, { count: totalSelected })}
              </Text>
            </TouchableOpacity>
          ) : null}
        </View>

        {data.pending_queue.length === 0 ? (
          <Text style={styles.emptyText}>{translate('admin.moneyOut.emptyQueue', language)}</Text>
        ) : (
          data.pending_queue.map((item) => {
            const checked =
              item.item_type === 'MERCHANT_PAYOUT'
                ? selectedSettleIds.includes(item.source_id)
                : selectedRefundIds.includes(item.source_id);
            const typeLabel =
              item.item_type === 'MERCHANT_PAYOUT'
                ? translate('admin.moneyOut.typePayout', language)
                : translate('admin.moneyOut.typeRefund', language);
            return (
              <TouchableOpacity
                key={`${item.item_type}-${item.source_id}`}
                style={styles.rowItem}
                onPress={() => toggleSelect(item.item_type, item.source_id)}
              >
                <Ionicons
                  name={checked ? 'checkbox' : 'square-outline'}
                  size={22}
                  color={checked ? colors.primary : colors.textMuted}
                />
                <View style={styles.rowMain}>
                  <Text style={styles.rowTitle}>{`${typeLabel} · ${item.recipient_name}`}</Text>
                  <Text style={styles.rowMeta}>
                    {`${item.provider} ${item.destination} · ${translate('admin.moneyOut.ageHours', language, { hours: item.age_hours })}`}
                  </Text>
                </View>
                <Text style={styles.amountText}>{formatTzs(item.amount_tzs)}</Text>
              </TouchableOpacity>
            );
          })
        )}
      </View>

      <AdminMoneyOutBatches
        batches={data.recent_batches}
        currentUserId={currentUserId}
        language={language}
        busy={busy}
        styles={styles}
        recordingItemId={recordingItemId}
        providerRef={providerRef}
        proofPath={proofPath}
        failingItemId={failingItemId}
        failReason={failReason}
        onApproveBatch={(id) =>
          runAction(async () => {
            await moneyOutRepository.approveBatch(id);
            showToast(translate('admin.moneyOut.actionSaved', language), 'success');
          })
        }
        onExportCsv={handleExportCsv}
        onStartRecord={setRecordingItemId}
        onCancelRecord={() => setRecordingItemId(null)}
        onChangeProviderRef={setProviderRef}
        onChangeProofPath={setProofPath}
        onSaveRef={handleSaveRef}
        onConfirmItem={(id) =>
          runAction(async () => {
            await moneyOutRepository.confirmItem(id);
            showToast(translate('admin.moneyOut.actionSaved', language), 'success');
          })
        }
        onStartFail={setFailingItemId}
        onCancelFail={() => setFailingItemId(null)}
        onChangeFailReason={setFailReason}
        onMarkFailed={handleMarkFailed}
      />

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>{translate('admin.moneyOut.reconcileTitle', language)}</Text>
        <TextInput
          style={[styles.input, styles.multilineInput]}
          multiline
          placeholder={translate('admin.moneyOut.reconcilePlaceholder', language)}
          placeholderTextColor={colors.textMuted}
          value={reconcileCsv}
          onChangeText={setReconcileCsv}
        />
        <TouchableOpacity style={styles.primaryBtn} disabled={busy} onPress={handleRunReconcile}>
          <Text style={styles.primaryBtnText}>{translate('admin.moneyOut.reconcileSubmit', language)}</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
};
