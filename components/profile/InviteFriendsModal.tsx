import React, { useEffect, useState, useCallback } from 'react';
import {
  Modal,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  ActivityIndicator,
  Linking,
  useWindowDimensions,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { useToast } from '../../context/ToastContext';
import { useThemedStyles } from '../../hooks/useThemedStyles';
import { ThemeColors } from '../../theme/palettes';
import { Spacing, Radii, Typography } from '../../constants/theme';
import { formatTzs, formatNumber, formatDateOnly } from '../../utils/format';
import { ReferralsRepository, ReferralSummaryResponse } from '../../repositories/referrals.repository';
import { buildWhatsAppInviteUrl } from '../../utils/referralDeepLink';
import { getPendingReferralCode, clearPendingReferralCode } from '../../utils/referralPendingCode';

interface InviteFriendsModalProps {
  visible: boolean;
  onClose: () => void;
  initialRefCode?: string | null;
}

export const InviteFriendsModal: React.FC<InviteFriendsModalProps> = ({
  visible,
  onClose,
  initialRefCode,
}) => {
  const { colors } = useTheme();
  const { language, t } = useLanguage();
  const { showToast } = useToast();
  const { width } = useWindowDimensions();
  const isWide = width > 768;
  const styles = useThemedStyles(createStyles);

  const [loading, setLoading] = useState(false);
  const [summary, setSummary] = useState<ReferralSummaryResponse | null>(null);
  const [inputCode, setInputCode] = useState('');
  const [applying, setApplying] = useState(false);
  const [applyError, setApplyError] = useState<string | null>(null);
  const [applySuccess, setApplySuccess] = useState(false);

  const loadSummary = useCallback(async () => {
    setLoading(true);
    try {
      const data = await ReferralsRepository.getMySummary();
      setSummary(data);
    } catch {
      // Non-fatal in guest/offline view
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!visible) return;
    setApplyError(null);
    setApplySuccess(false);
    void loadSummary();
    if (initialRefCode) {
      setInputCode(initialRefCode);
    } else {
      void getPendingReferralCode().then((pending) => {
        if (pending) setInputCode(pending);
      });
    }
  }, [visible, initialRefCode, loadSummary]);

  const handleCopyCode = async () => {
    if (!summary?.code) return;
    try {
      if (Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.clipboard) {
        await navigator.clipboard.writeText(summary.code);
      }
      showToast(t('inviteCodeCopied'), 'success');
    } catch {
      showToast(t('inviteCodeCopied'), 'success');
    }
  };

  const handleShareWhatsApp = async () => {
    if (!summary?.code) return;
    const url = buildWhatsAppInviteUrl(
      summary.code,
      language === 'sw' ? 'sw' : 'en',
      summary.settings.friend_tzs,
      summary.settings.min_order_tzs
    );
    await Linking.openURL(url);
  };

  const handleApplyCode = async () => {
    const trimmed = inputCode.trim().toUpperCase();
    if (!trimmed) return;
    setApplying(true);
    setApplyError(null);
    setApplySuccess(false);
    try {
      const res = await ReferralsRepository.applyCode(trimmed);
      if (res.ok) {
        setApplySuccess(true);
        await clearPendingReferralCode();
        await loadSummary();
      } else {
        setApplyError(t('inviteApplyGenericError'));
      }
    } catch {
      setApplyError(t('inviteApplyGenericError'));
    } finally {
      setApplying(false);
    }
  };

  const statusLabel = (status: string) => {
    if (status === 'REWARDED') return t('inviteStatusRewarded');
    if (status === 'QUALIFIED') return t('inviteStatusQualified');
    if (status === 'REJECTED') return t('inviteStatusRejected');
    return t('inviteStatusPending');
  };

  const explainerText = t('inviteRewardExplainer')
    .replace('{friend}', summary ? formatNumber(summary.settings.friend_tzs) : '2,000')
    .replace('{min}', summary ? formatNumber(summary.settings.min_order_tzs) : '8,000')
    .replace('{referrer}', summary ? formatNumber(summary.settings.referrer_tzs) : '2,000');

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
        <View style={styles.header}>
          <TouchableOpacity onPress={onClose} style={styles.closeBtn} accessibilityRole="button" accessibilityLabel={t('dishModalCancel')}>
            <Ionicons name="close" size={24} color={colors.textPrimary} />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>{t('inviteFriendsTitle')}</Text>
          <View style={{ width: 36 }} />
        </View>

        <ScrollView contentContainerStyle={[styles.scroll, isWide && styles.scrollWide]}>
          <View style={[styles.container, isWide && styles.containerWide]}>
            <View style={styles.heroCard}>
              <View style={styles.heroIconWrap}>
                <Ionicons name="gift-outline" size={28} color={colors.primary} />
              </View>
              <Text style={styles.heroTitle}>{t('inviteFriendsTitle')}</Text>
              <Text style={styles.heroSubtitle}>{t('inviteFriendsSubtitle')}</Text>
              <Text style={styles.explainer}>{explainerText}</Text>

              {loading ? (
                <ActivityIndicator color={colors.primary} style={{ marginVertical: 16 }} />
              ) : summary?.code ? (
                <View style={styles.codeSection}>
                  <Text style={styles.codeLabel}>{t('inviteYourCodeLabel')}</Text>
                  <View style={styles.codeBox}>
                    <Text style={styles.codeText}>{summary.code}</Text>
                    <TouchableOpacity onPress={handleCopyCode} style={styles.copyBtn}>
                      <Ionicons name="copy-outline" size={16} color={colors.primary} />
                      <Text style={styles.copyBtnText}>{t('inviteCopyCodeBtn')}</Text>
                    </TouchableOpacity>
                  </View>

                  <TouchableOpacity
                    style={styles.whatsappBtn}
                    onPress={handleShareWhatsApp}
                    accessibilityRole="button"
                  >
                    <Ionicons name="logo-whatsapp" size={20} color={colors.onPrimary} />
                    <Text style={styles.whatsappBtnText}>{t('inviteShareWhatsAppBtn')}</Text>
                  </TouchableOpacity>
                </View>
              ) : null}
            </View>

            {(summary?.can_apply_code || inputCode.length > 0) && (
              <View style={styles.card}>
                <Text style={styles.sectionTitle}>{t('inviteApplySectionTitle')}</Text>
                <View style={styles.inputRow}>
                  <TextInput
                    style={styles.input}
                    value={inputCode}
                    onChangeText={(txt) => setInputCode(txt.toUpperCase())}
                    placeholder={t('inviteApplyPlaceholder')}
                    placeholderTextColor={colors.textMuted}
                    autoCapitalize="characters"
                    maxLength={8}
                  />
                  <TouchableOpacity
                    style={[styles.applyBtn, applying && { opacity: 0.6 }]}
                    onPress={handleApplyCode}
                    disabled={applying || !inputCode.trim()}
                  >
                    {applying ? (
                      <ActivityIndicator size="small" color={colors.onPrimary} />
                    ) : (
                      <Text style={styles.applyBtnText}>{t('inviteApplyBtn')}</Text>
                    )}
                  </TouchableOpacity>
                </View>
                {applyError && <Text style={styles.errorText}>{applyError}</Text>}
                {applySuccess && <Text style={styles.successText}>{t('inviteApplySuccess')}</Text>}
              </View>
            )}

            <View style={styles.card}>
              <Text style={styles.sectionTitle}>{t('inviteVouchersTitle')}</Text>
              {!summary?.vouchers?.length ? (
                <Text style={styles.emptyText}>{t('inviteVouchersEmpty')}</Text>
              ) : (
                summary.vouchers.map((v) => (
                  <View key={v.id} style={styles.rowItem}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.rowTitle}>{v.code}</Text>
                      <Text style={styles.rowSub}>
                        {`${formatTzs(v.discount_fixed_tzs)} · ${formatTzs(v.min_subtotal_tzs)}`}
                      </Text>
                    </View>
                  </View>
                ))
              )}
            </View>

            <View style={styles.card}>
              <Text style={styles.sectionTitle}>{t('inviteHistoryTitle')}</Text>
              {!summary?.referrals?.length ? (
                <Text style={styles.emptyText}>{t('inviteHistoryEmpty')}</Text>
              ) : (
                summary.referrals.map((r) => (
                  <View key={r.id} style={styles.rowItem}>
                    <Text style={styles.rowTitle}>{statusLabel(r.status)}</Text>
                    <Text style={styles.rowSub}>{formatDateOnly(r.created_at)}</Text>
                  </View>
                ))
              )}
            </View>
          </View>
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    safeArea: { flex: 1, backgroundColor: colors.appBackground },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: Spacing.md,
      paddingVertical: Spacing.sm,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
      backgroundColor: colors.card,
    },
    closeBtn: { padding: 6 },
    headerTitle: {
      fontSize: Typography.heading.fontSize,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    scroll: { padding: Spacing.md, paddingBottom: Spacing.xl },
    scrollWide: { alignItems: 'center' },
    container: { width: '100%', gap: Spacing.md },
    containerWide: { maxWidth: 640 },
    heroCard: {
      backgroundColor: colors.card,
      borderRadius: Radii.lg,
      borderWidth: 1,
      borderColor: colors.border,
      padding: Spacing.lg,
      alignItems: 'center',
      gap: Spacing.sm,
    },
    heroIconWrap: {
      width: 56,
      height: 56,
      borderRadius: 28,
      backgroundColor: colors.primarySoft,
      alignItems: 'center',
      justifyContent: 'center',
    },
    heroTitle: { fontSize: Typography.heading.fontSize, fontWeight: '800', color: colors.textPrimary, textAlign: 'center' },
    heroSubtitle: { fontSize: Typography.body.fontSize, color: colors.textSecondary, textAlign: 'center' },
    explainer: { fontSize: Typography.labelLarge.fontSize, color: colors.textMuted, textAlign: 'center', lineHeight: 19 },
    codeSection: { width: '100%', marginTop: Spacing.sm, gap: Spacing.sm },
    codeLabel: { fontSize: Typography.caption.fontSize, fontWeight: '600', color: colors.textMuted, textAlign: 'center' },
    codeBox: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      backgroundColor: colors.surfaceInteractive,
      borderRadius: Radii.md,
      borderWidth: 1,
      borderColor: colors.border,
      paddingHorizontal: Spacing.md,
      paddingVertical: Spacing.sm,
    },
    codeText: { fontSize: Typography.heading.fontSize, fontWeight: '800', letterSpacing: 2, color: colors.textPrimary },
    copyBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, padding: 6 },
    copyBtnText: { fontSize: Typography.labelLarge.fontSize, fontWeight: '700', color: colors.primary },
    whatsappBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      backgroundColor: colors.success,
      borderRadius: Radii.md,
      paddingVertical: 13,
      paddingHorizontal: Spacing.md,
    },
    whatsappBtnText: { color: colors.onPrimary, fontSize: Typography.bodyLarge.fontSize, fontWeight: '700' },
    card: {
      backgroundColor: colors.card,
      borderRadius: Radii.lg,
      borderWidth: 1,
      borderColor: colors.border,
      padding: Spacing.md,
      gap: Spacing.sm,
    },
    sectionTitle: { fontSize: Typography.bodyLarge.fontSize, fontWeight: '700', color: colors.textPrimary },
    inputRow: { flexDirection: 'row', gap: Spacing.sm },
    input: {
      flex: 1,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: Radii.md,
      paddingHorizontal: Spacing.sm,
      paddingVertical: 10,
      fontSize: Typography.bodyLarge.fontSize,
      fontWeight: '700',
      color: colors.textPrimary,
      backgroundColor: colors.appBackground,
    },
    applyBtn: {
      backgroundColor: colors.primary,
      borderRadius: Radii.md,
      paddingHorizontal: Spacing.md,
      justifyContent: 'center',
      alignItems: 'center',
    },
    applyBtnText: { color: colors.onPrimary, fontSize: Typography.body.fontSize, fontWeight: '700' },
    errorText: { fontSize: Typography.labelLarge.fontSize, color: colors.danger, fontWeight: '600' },
    successText: { fontSize: Typography.labelLarge.fontSize, color: colors.success, fontWeight: '600' },
    emptyText: { fontSize: Typography.labelLarge.fontSize, color: colors.textMuted },
    rowItem: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingVertical: 8,
      borderTopWidth: 1,
      borderTopColor: colors.divider,
    },
    rowTitle: { fontSize: Typography.body.fontSize, fontWeight: '700', color: colors.textPrimary },
    rowSub: { fontSize: Typography.caption.fontSize, color: colors.textSecondary },
  });
