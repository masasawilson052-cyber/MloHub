import React from 'react';
import { View, Text, TextInput, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../../context/ThemeContext';
import { formatTzs } from '../../../config/platformFees';
import { translate } from '../../../i18n/translate';
import type { ManualPayoutBatch } from '../../../repositories/moneyOut.repository';
import type { createAdminMoneyOutStyles } from './AdminMoneyOutStyles';

interface AdminMoneyOutBatchesProps {
  batches: ManualPayoutBatch[];
  currentUserId?: string;
  language: 'en' | 'sw';
  busy: boolean;
  styles: ReturnType<typeof createAdminMoneyOutStyles>;
  recordingItemId: string | null;
  providerRef: string;
  proofPath: string;
  failingItemId: string | null;
  failReason: string;
  onApproveBatch: (batchId: string) => void;
  onExportCsv: (batchId: string, batchCode: string) => void;
  onStartRecord: (itemId: string) => void;
  onCancelRecord: () => void;
  onChangeProviderRef: (v: string) => void;
  onChangeProofPath: (v: string) => void;
  onSaveRef: () => void;
  onConfirmItem: (itemId: string) => void;
  onStartFail: (itemId: string) => void;
  onCancelFail: () => void;
  onChangeFailReason: (v: string) => void;
  onMarkFailed: () => void;
}

export const AdminMoneyOutBatches: React.FC<AdminMoneyOutBatchesProps> = ({
  batches,
  currentUserId,
  language,
  busy,
  styles,
  recordingItemId,
  providerRef,
  proofPath,
  failingItemId,
  failReason,
  onApproveBatch,
  onExportCsv,
  onStartRecord,
  onCancelRecord,
  onChangeProviderRef,
  onChangeProofPath,
  onSaveRef,
  onConfirmItem,
  onStartFail,
  onCancelFail,
  onChangeFailReason,
  onMarkFailed,
}) => {
  const { colors } = useTheme();

  return (
    <>
      <View style={styles.card}>
        <Text style={styles.sectionTitle}>{translate('admin.moneyOut.batchesTitle', language)}</Text>
        {batches.length === 0 ? (
          <Text style={styles.emptyText}>{translate('admin.moneyOut.noBatches', language)}</Text>
        ) : (
          batches.map((batch) => (
            <View key={batch.id} style={styles.card}>
              <View style={styles.headerRow}>
                <Text style={styles.rowTitle}>{`${batch.batch_code} (${batch.status})`}</Text>
                <Text style={styles.amountText}>{formatTzs(batch.total_amount_tzs)}</Text>
              </View>
              <View style={styles.btnRow}>
                {batch.status === 'PENDING_APPROVAL' && batch.prepared_by !== currentUserId ? (
                  <TouchableOpacity style={styles.primaryBtn} disabled={busy} onPress={() => onApproveBatch(batch.id)}>
                    <Text style={styles.primaryBtnText}>{translate('admin.moneyOut.approveBatch', language)}</Text>
                  </TouchableOpacity>
                ) : null}
                {['APPROVED', 'EXPORTED', 'PARTIALLY_CONFIRMED'].includes(batch.status) ? (
                  <TouchableOpacity
                    style={styles.secondaryBtn}
                    disabled={busy}
                    onPress={() => onExportCsv(batch.id, batch.batch_code)}
                  >
                    <Ionicons name="download-outline" size={16} color={colors.textPrimary} />
                    <Text style={styles.secondaryBtnText}>{translate('admin.moneyOut.exportCsv', language)}</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
              {(batch.items || []).map((it) => (
                <View key={it.id} style={styles.rowItem}>
                  <View style={styles.rowMain}>
                    <Text style={styles.rowTitle}>{`${it.recipient_name} · ${it.status}`}</Text>
                    <Text style={styles.rowMeta}>
                      {`${it.provider} ${it.masked_destination}${it.provider_reference ? ` · ${it.provider_reference}` : ''}`}
                    </Text>
                    <View style={styles.btnRow}>
                      {it.status === 'QUEUED' && ['APPROVED', 'EXPORTED', 'PARTIALLY_CONFIRMED'].includes(batch.status) ? (
                        <TouchableOpacity style={styles.secondaryBtn} onPress={() => onStartRecord(it.id)}>
                          <Text style={styles.secondaryBtnText}>{translate('admin.moneyOut.recordRef', language)}</Text>
                        </TouchableOpacity>
                      ) : null}
                      {it.status === 'REFERENCE_RECORDED' && it.recorded_by !== currentUserId ? (
                        <TouchableOpacity style={styles.primaryBtn} disabled={busy} onPress={() => onConfirmItem(it.id)}>
                          <Text style={styles.primaryBtnText}>{translate('admin.moneyOut.confirmPaid', language)}</Text>
                        </TouchableOpacity>
                      ) : null}
                      {['QUEUED', 'REFERENCE_RECORDED'].includes(it.status) ? (
                        <TouchableOpacity style={styles.dangerBtn} onPress={() => onStartFail(it.id)}>
                          <Text style={styles.dangerBtnText}>{translate('admin.moneyOut.markFailed', language)}</Text>
                        </TouchableOpacity>
                      ) : null}
                    </View>
                  </View>
                  <Text style={styles.amountText}>{formatTzs(it.amount_tzs)}</Text>
                </View>
              ))}
            </View>
          ))
        )}
      </View>

      {recordingItemId ? (
        <View style={styles.card}>
          <TextInput
            style={styles.input}
            placeholder={translate('admin.moneyOut.refPlaceholder', language)}
            placeholderTextColor={colors.textMuted}
            value={providerRef}
            onChangeText={onChangeProviderRef}
          />
          <TextInput
            style={styles.input}
            placeholder={translate('admin.moneyOut.proofPlaceholder', language)}
            placeholderTextColor={colors.textMuted}
            value={proofPath}
            onChangeText={onChangeProofPath}
          />
          <View style={styles.btnRow}>
            <TouchableOpacity style={styles.primaryBtn} disabled={busy} onPress={onSaveRef}>
              <Text style={styles.primaryBtnText}>{translate('admin.moneyOut.save', language)}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.secondaryBtn} onPress={onCancelRecord}>
              <Text style={styles.secondaryBtnText}>{translate('admin.moneyOut.cancel', language)}</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : null}

      {failingItemId ? (
        <View style={styles.card}>
          <TextInput
            style={styles.input}
            placeholder={translate('admin.moneyOut.reasonPlaceholder', language)}
            placeholderTextColor={colors.textMuted}
            value={failReason}
            onChangeText={onChangeFailReason}
          />
          <View style={styles.btnRow}>
            <TouchableOpacity style={styles.dangerBtn} disabled={busy} onPress={onMarkFailed}>
              <Text style={styles.dangerBtnText}>{translate('admin.moneyOut.markFailed', language)}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.secondaryBtn} onPress={onCancelFail}>
              <Text style={styles.secondaryBtnText}>{translate('admin.moneyOut.cancel', language)}</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : null}
    </>
  );
};
