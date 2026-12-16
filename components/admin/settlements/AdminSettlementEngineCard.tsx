import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../../context/ThemeContext';
import { useThemedStyles } from '../../../hooks/useThemedStyles';
import { useToast } from '../../../context/ToastContext';
import { translate } from '../../../i18n/translate';
import {
  AdminMoneyControlsState,
  mapMoneyControlErrorToI18nKey,
  moneyControlsRepository,
} from '../../../repositories/moneyControls.repository';
import { createAdminMoneyOutStyles } from './AdminMoneyOutStyles';

interface AdminSettlementEngineCardProps {
  currentUserId?: string;
  language?: 'en' | 'sw';
  onChanged?: () => void;
}

export const AdminSettlementEngineCard: React.FC<AdminSettlementEngineCardProps> = ({
  currentUserId,
  language = 'en',
  onChanged,
}) => {
  const { colors } = useTheme();
  const styles = useThemedStyles(createAdminMoneyOutStyles);
  const { showToast } = useToast();

  const [state, setState] = useState<AdminMoneyControlsState | null>(null);
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState('');

  const loadState = useCallback(async () => {
    try {
      setState(await moneyControlsRepository.getState());
    } catch {
      setState(null);
    }
  }, []);

  useEffect(() => {
    loadState();
  }, [loadState]);

  const reportError = (err: unknown) => {
    const raw = err instanceof Error ? err.message : '';
    const key = raw ? mapMoneyControlErrorToI18nKey(raw) : null;
    showToast(key ? translate(key, language) : raw || translate('common.error', language), 'error');
  };

  if (!state) return null;

  const nextEngine: 'V1' | 'V2' = state.settlement_engine === 'V1' ? 'V2' : 'V1';

  const handleRequestSwitch = async () => {
    setBusy(true);
    try {
      await moneyControlsRepository.requestEngineSwitch(nextEngine, reason.trim());
      setReason('');
      showToast(translate('admin.moneyControls.savedToast', language), 'success');
      await loadState();
      onChanged?.();
    } catch (err) {
      reportError(err);
    } finally {
      setBusy(false);
    }
  };

  const handleDecision = async (requestId: string, approve: boolean) => {
    setBusy(true);
    try {
      await moneyControlsRepository.approveEngineSwitch(requestId, approve);
      showToast(translate('admin.moneyControls.savedToast', language), 'success');
      await loadState();
      onChanged?.();
    } catch (err) {
      reportError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.card}>
      <View style={styles.headerRow}>
        <Text style={styles.sectionTitle}>{translate('admin.moneyControls.engineTitle', language)}</Text>
        <View style={styles.badge}>
          <Text style={styles.badgeText}>
            {translate('admin.moneyControls.engineActive', language, { engine: state.settlement_engine })}
          </Text>
        </View>
      </View>

      <Text style={styles.rowMeta}>{translate('admin.moneyControls.engineCodNote', language)}</Text>

      {state.pending_engine_requests.length > 0 ? (
        <View style={styles.card}>
          <Text style={styles.rowTitle}>{translate('admin.moneyControls.pendingEngineTitle', language)}</Text>
          {state.pending_engine_requests.map((req) => {
            const isSame = Boolean(currentUserId && req.requested_by === currentUserId);
            return (
              <View key={req.id} style={styles.rowItem}>
                <View style={styles.rowMain}>
                  <Text style={styles.rowTitle}>{`${req.from_engine} -> ${req.to_engine} · ${req.requested_by_name}`}</Text>
                  <Text style={styles.rowMeta}>{req.reason}</Text>
                  {isSame ? (
                    <Text style={styles.rowMeta}>{translate('admin.moneyControls.awaitingOtherAdmin', language)}</Text>
                  ) : (
                    <View style={styles.btnRow}>
                      <TouchableOpacity style={styles.primaryBtn} disabled={busy} onPress={() => handleDecision(req.id, true)}>
                        <Text style={styles.primaryBtnText}>{translate('admin.moneyControls.approveBtn', language)}</Text>
                      </TouchableOpacity>
                      <TouchableOpacity style={styles.dangerBtn} disabled={busy} onPress={() => handleDecision(req.id, false)}>
                        <Text style={styles.dangerBtnText}>{translate('admin.moneyControls.rejectBtn', language)}</Text>
                      </TouchableOpacity>
                    </View>
                  )}
                </View>
              </View>
            );
          })}
        </View>
      ) : null}

      <TextInput
        style={styles.input}
        placeholder={translate('admin.moneyControls.reasonPlaceholder', language)}
        placeholderTextColor={colors.textMuted}
        value={reason}
        onChangeText={setReason}
      />

      <TouchableOpacity style={styles.primaryBtn} disabled={busy} onPress={handleRequestSwitch}>
        <Ionicons name="swap-horizontal-outline" size={16} color={colors.white} />
        <Text style={styles.primaryBtnText}>
          {translate('admin.moneyControls.requestEngineSwitch', language, { engine: nextEngine })}
        </Text>
      </TouchableOpacity>
    </View>
  );
};
