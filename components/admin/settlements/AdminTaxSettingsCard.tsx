import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, Switch, ActivityIndicator } from 'react-native';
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

interface AdminTaxSettingsCardProps {
  currentUserId?: string;
  language?: 'en' | 'sw';
  onChanged?: () => void;
}

export const AdminTaxSettingsCard: React.FC<AdminTaxSettingsCardProps> = ({
  currentUserId,
  language = 'en',
  onChanged,
}) => {
  const { colors } = useTheme();
  const styles = useThemedStyles(createAdminMoneyOutStyles);
  const { showToast } = useToast();

  const [state, setState] = useState<AdminMoneyControlsState | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const [vatRegistered, setVatRegistered] = useState(false);
  const [vatNumber, setVatNumber] = useState('');
  const [vatRatePct, setVatRatePct] = useState('18');
  const [vatInclusive, setVatInclusive] = useState(true);
  const [effectiveDate, setEffectiveDate] = useState('');
  const [legalName, setLegalName] = useState('');
  const [address, setAddress] = useState('');
  const [tin, setTin] = useState('');
  const [fiscalEnabled, setFiscalEnabled] = useState(false);
  const [fiscalProvider, setFiscalProvider] = useState<'NONE' | 'VFD_STUB'>('NONE');
  const [reason, setReason] = useState('');

  const loadState = useCallback(async () => {
    setLoading(true);
    try {
      const s = await moneyControlsRepository.getState();
      setState(s);
      setVatRegistered(s.vat_registered);
      setVatNumber(s.vat_number || '');
      setVatRatePct(String(Math.round((s.vat_rate_bps || 1800) / 100)));
      setVatInclusive(s.vat_prices_inclusive);
      setEffectiveDate(s.vat_effective_from ? s.vat_effective_from.slice(0, 10) : '');
      setLegalName(s.platform_legal_name || '');
      setAddress(s.platform_address || '');
      setTin(s.platform_tin || '');
      setFiscalEnabled(s.fiscal_receipts_enabled);
      setFiscalProvider(s.fiscal_receipt_provider === 'VFD_STUB' ? 'VFD_STUB' : 'NONE');
    } catch {
      // Non-finance admins may not load finance controls; keep card silent/hidden
      setState(null);
    } finally {
      setLoading(false);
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

  const handleSubmitRequest = async () => {
    const pct = Number.parseFloat(vatRatePct) || 0;
    const rateBps = Math.max(0, Math.min(5000, Math.round(pct * 100)));
    const isoEffective = effectiveDate.trim() ? `${effectiveDate.trim()}T00:00:00+03:00` : null;

    setBusy(true);
    try {
      await moneyControlsRepository.requestTaxSettingsChange({
        vatRegistered,
        vatNumber: vatNumber.trim(),
        vatRateBps: rateBps,
        vatPricesInclusive: vatInclusive,
        vatEffectiveFrom: isoEffective,
        fiscalReceiptsEnabled: fiscalEnabled,
        fiscalReceiptProvider: fiscalProvider,
        platformLegalName: legalName.trim(),
        platformAddress: address.trim(),
        platformTin: tin.trim(),
        reason: reason.trim(),
      });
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
      await moneyControlsRepository.approveTaxSettingsChange(requestId, approve);
      showToast(translate('admin.moneyControls.savedToast', language), 'success');
      await loadState();
      onChanged?.();
    } catch (err) {
      reportError(err);
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  if (!state) return null;

  return (
    <View style={styles.card}>
      <Text style={styles.sectionTitle}>{translate('admin.moneyControls.taxTitle', language)}</Text>

      {state.pending_tax_requests.length > 0 ? (
        <View style={styles.card}>
          <Text style={styles.rowTitle}>{translate('admin.moneyControls.pendingTaxTitle', language)}</Text>
          {state.pending_tax_requests.map((req) => {
            const isSame = Boolean(currentUserId && req.requested_by === currentUserId);
            return (
              <View key={req.id} style={styles.rowItem}>
                <View style={styles.rowMain}>
                  <Text style={styles.rowTitle}>
                    {translate('admin.moneyControls.requestedByLine', language, {
                      name: req.requested_by_name,
                      date: req.vat_effective_from ? req.vat_effective_from.slice(0, 10) : '—',
                    })}
                  </Text>
                  <Text style={styles.rowMeta}>
                    {`VAT: ${req.vat_registered ? req.vat_number : 'OFF'} · ${Math.round(req.vat_rate_bps / 100)}% · ${req.fiscal_receipt_provider} · ${req.reason}`}
                  </Text>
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

      <View style={styles.headerRow}>
        <Text style={styles.rowTitle}>{translate('admin.moneyControls.vatRegisteredLabel', language)}</Text>
        <Switch value={vatRegistered} onValueChange={setVatRegistered} />
      </View>

      {vatRegistered ? (
        <>
          <TextInput
            style={styles.input}
            placeholder={translate('admin.moneyControls.vatNumberPlaceholder', language)}
            placeholderTextColor={colors.textMuted}
            value={vatNumber}
            onChangeText={setVatNumber}
          />
          <TextInput
            style={styles.input}
            placeholder={translate('admin.moneyControls.vatRatePlaceholder', language)}
            placeholderTextColor={colors.textMuted}
            keyboardType="numeric"
            value={vatRatePct}
            onChangeText={setVatRatePct}
          />
          <TextInput
            style={styles.input}
            placeholder={translate('admin.moneyControls.effectiveDatePlaceholder', language)}
            placeholderTextColor={colors.textMuted}
            value={effectiveDate}
            onChangeText={setEffectiveDate}
          />
          <View style={styles.headerRow}>
            <Text style={styles.rowTitle}>{translate('admin.moneyControls.vatInclusiveLabel', language)}</Text>
            <Switch value={vatInclusive} onValueChange={setVatInclusive} />
          </View>
        </>
      ) : null}

      <TextInput
        style={styles.input}
        placeholder={translate('admin.moneyControls.legalNamePlaceholder', language)}
        placeholderTextColor={colors.textMuted}
        value={legalName}
        onChangeText={setLegalName}
      />
      <TextInput
        style={styles.input}
        placeholder={translate('admin.moneyControls.addressPlaceholder', language)}
        placeholderTextColor={colors.textMuted}
        value={address}
        onChangeText={setAddress}
      />
      <TextInput
        style={styles.input}
        placeholder={translate('admin.moneyControls.tinPlaceholder', language)}
        placeholderTextColor={colors.textMuted}
        value={tin}
        onChangeText={setTin}
      />

      <View style={styles.headerRow}>
        <Text style={styles.rowTitle}>{translate('admin.moneyControls.fiscalEnabledLabel', language)}</Text>
        <Switch value={fiscalEnabled} onValueChange={setFiscalEnabled} />
      </View>

      <View style={styles.btnRow}>
        {(['NONE', 'VFD_STUB'] as const).map((prov) => (
          <TouchableOpacity
            key={prov}
            style={fiscalProvider === prov ? styles.primaryBtn : styles.secondaryBtn}
            onPress={() => setFiscalProvider(prov)}
          >
            <Text style={fiscalProvider === prov ? styles.primaryBtnText : styles.secondaryBtnText}>
              {translate('admin.moneyControls.fiscalProviderLabel', language, { provider: prov })}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      {fiscalProvider === 'VFD_STUB' ? (
        <View style={styles.pausedBanner}>
          <View style={styles.headerRow}>
            <Ionicons name="warning-outline" size={18} color={colors.error} />
            <Text style={styles.pausedText}>{translate('admin.moneyControls.vfdStubWarning', language)}</Text>
          </View>
        </View>
      ) : null}

      <TextInput
        style={styles.input}
        placeholder={translate('admin.moneyControls.reasonPlaceholder', language)}
        placeholderTextColor={colors.textMuted}
        value={reason}
        onChangeText={setReason}
      />

      <TouchableOpacity style={styles.primaryBtn} disabled={busy} onPress={handleSubmitRequest}>
        <Text style={styles.primaryBtnText}>{translate('admin.moneyControls.requestTaxChange', language)}</Text>
      </TouchableOpacity>
    </View>
  );
};
