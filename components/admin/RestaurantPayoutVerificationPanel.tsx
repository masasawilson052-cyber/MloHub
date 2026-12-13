import { Typography } from '../../theme/typography';
import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
} from 'react-native';
import { PayoutsRepository } from '../../repositories/payouts.repository';
import { MerchantPayoutDestination } from '../../types/domain';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { useToast } from '../../context/ToastContext';
import { translate } from '../../i18n/translate';

interface RestaurantPayoutVerificationPanelProps {
  restaurantId: string;
  onStatusChanged?: () => void;
}

export const RestaurantPayoutVerificationPanel: React.FC<RestaurantPayoutVerificationPanelProps> = ({
  restaurantId,
  onStatusChanged,
}) => {
  const { colors } = useTheme();
  const { language, t } = useLanguage();
  const { showToast } = useToast();
  const isSw = language === 'sw';

  const [destinations, setDestinations] = useState<MerchantPayoutDestination[]>([]);
  const [loading, setLoading] = useState(false);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [mode, setMode] = useState<'VERIFY' | 'REJECT' | null>(null);
  const [verifiedName, setVerifiedName] = useState('');
  const [verificationRef, setVerificationRef] = useState('');
  const [rejectReason, setRejectReason] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!restaurantId) return;
    setLoading(true);
    try {
      setDestinations(await PayoutsRepository.listDestinations(restaurantId));
    } catch (e: any) {
      showToast({ message: e?.message || t('adminActionFailed'), type: 'error' });
    } finally {
      setLoading(false);
    }
  }, [restaurantId, showToast, t]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleVerify = async (destinationId: string) => {
    if (!verifiedName.trim() || !verificationRef.trim()) {
      showToast({
        message: translate("admin.restaurantPayoutVerifi.enterVerifiedAccountName", isSw ? 'sw' : 'en'),
        type: 'error',
      });
      return;
    }
    setBusy(true);
    try {
      await PayoutsRepository.reviewDestination(destinationId, 'VERIFIED', {
        verifiedAccountName: verifiedName.trim(),
        verificationReference: verificationRef.trim(),
      });
      showToast({ message: translate("admin.restaurantPayoutVerifi.payoutDestinationVerified", isSw ? 'sw' : 'en'), type: 'success' });
      setActiveId(null);
      setMode(null);
      await load();
      onStatusChanged?.();
    } catch (e: any) {
      showToast({ message: e?.message || t('adminActionFailed'), type: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const handleReject = async (destinationId: string) => {
    if (rejectReason.trim().length < 4) {
      showToast({ message: t('adminReasonRequired'), type: 'error' });
      return;
    }
    setBusy(true);
    try {
      await PayoutsRepository.reviewDestination(destinationId, 'REJECTED', {
        reason: rejectReason.trim(),
      });
      showToast({ message: translate("admin.restaurantPayoutVerifi.payoutDestinationRejected", isSw ? 'sw' : 'en'), type: 'success' });
      setActiveId(null);
      setMode(null);
      await load();
      onStatusChanged?.();
    } catch (e: any) {
      showToast({ message: e?.message || t('adminActionFailed'), type: 'error' });
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <ActivityIndicator color={colors.primary} style={{ marginVertical: 16 }} />;

  return (
    <View style={styles.wrap}>
      {destinations.length === 0 ? (
        <Text style={{ color: colors.textSecondary, fontSize: Typography.bodySmall.fontSize }}>
          {translate("admin.restaurantPayoutVerifi.noPayoutDestinationsConfigured", isSw ? 'sw' : 'en')}
        </Text>
      ) : (
        destinations.map((dest) => (
          <View key={dest.id} style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={styles.rowTop}>
              <Text style={{ fontWeight: '800', color: colors.textPrimary }}>{dest.provider} • {dest.maskedAccountIdentifier}</Text>
              <Text style={{ fontWeight: '800', fontSize: Typography.caption.fontSize, color: dest.verificationStatus === 'VERIFIED' ? colors.success : colors.warning }}>
                {dest.verificationStatus}
              </Text>
            </View>
            <Text style={{ color: colors.textSecondary, fontSize: Typography.caption.fontSize }}>{dest.accountName}</Text>

            {dest.verificationStatus !== 'VERIFIED' && (
              <View style={styles.btnRow}>
                <TouchableOpacity
                  style={[styles.btn, { backgroundColor: colors.success }]}
                  onPress={() => { setActiveId(dest.id); setMode('VERIFY'); setVerifiedName(dest.accountName || ''); }}
                >
                  <Text style={styles.btnText}>{translate("admin.restaurantPayoutVerifi.verify", isSw ? 'sw' : 'en')}</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.btn, { backgroundColor: colors.danger }]}
                  onPress={() => { setActiveId(dest.id); setMode('REJECT'); setRejectReason(''); }}
                >
                  <Text style={styles.btnText}>{translate("admin.reviewDecision.reject", isSw ? 'sw' : 'en')}</Text>
                </TouchableOpacity>
              </View>
            )}

            {activeId === dest.id && mode === 'VERIFY' && (
              <View style={styles.form}>
                <TextInput
                  style={[styles.input, { backgroundColor: colors.inputBackground, borderColor: colors.border, color: colors.textPrimary }]}
                  value={verifiedName}
                  onChangeText={setVerifiedName}
                  placeholder={translate("admin.restaurantPayoutVerifi.verifiedAccountName", isSw ? 'sw' : 'en')}
                  placeholderTextColor={colors.inputPlaceholder}
                />
                <TextInput
                  style={[styles.input, { backgroundColor: colors.inputBackground, borderColor: colors.border, color: colors.textPrimary }]}
                  value={verificationRef}
                  onChangeText={setVerificationRef}
                  placeholder={translate("admin.restaurantPayoutVerifi.verificationReference", isSw ? 'sw' : 'en')}
                  placeholderTextColor={colors.inputPlaceholder}
                />
                <TouchableOpacity disabled={busy} style={[styles.btn, { backgroundColor: colors.primary }]} onPress={() => handleVerify(dest.id)}>
                  <Text style={styles.btnText}>{busy ? '...' : t('adminConfirm')}</Text>
                </TouchableOpacity>
              </View>
            )}

            {activeId === dest.id && mode === 'REJECT' && (
              <View style={styles.form}>
                <TextInput
                  style={[styles.input, { backgroundColor: colors.inputBackground, borderColor: colors.border, color: colors.textPrimary }]}
                  value={rejectReason}
                  onChangeText={setRejectReason}
                  placeholder={t('adminSwitchReasonPlaceholder')}
                  placeholderTextColor={colors.inputPlaceholder}
                />
                <TouchableOpacity disabled={busy} style={[styles.btn, { backgroundColor: colors.danger }]} onPress={() => handleReject(dest.id)}>
                  <Text style={styles.btnText}>{busy ? '...' : t('adminConfirm')}</Text>
                </TouchableOpacity>
              </View>
            )}
          </View>
        ))
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: { gap: 10 },
  card: { borderWidth: 1, borderRadius: 10, padding: 12, gap: 6 },
  rowTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  btnRow: { flexDirection: 'row', gap: 8, marginTop: 4 },
  btn: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8, alignSelf: 'flex-start' },
  btnText: { fontSize: Typography.caption.fontSize, fontWeight: '800' },
  form: { gap: 8, marginTop: 6 },
  input: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, fontSize: Typography.bodySmall.fontSize },
});
