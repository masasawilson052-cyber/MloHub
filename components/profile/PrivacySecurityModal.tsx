import { useThemedStyles } from '../../hooks/useThemedStyles';
import { Typography } from '../../theme/typography';
import React, { useState } from 'react';
import {
  Modal,
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  TextInput,
  Platform,
  ActivityIndicator,
  Switch,
  Share,
} from 'react-native';
import { LegalConsentRepository } from '../../repositories/legalConsent.repository';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { Spacing, Radii } from '../../constants/theme';
import { useLanguage } from '../../context/LanguageContext';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useTheme } from '../../context/ThemeContext';
import { ThemeColors } from '../../theme/palettes';
import { supabase, isSupabaseConfigured } from '../../lib/supabase';
import { Button } from '../ui/Button';
import { translate } from '../../i18n/translate';
import { analytics } from '../../services/analytics';

interface PrivacySecurityModalProps {
  visible: boolean;
  onClose: () => void;
}

export const PrivacySecurityModal: React.FC<PrivacySecurityModalProps> = ({
  visible,
  onClose,
}) => {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const { language } = useLanguage();
  const { isAuthenticated, logout } = useAuth();
  const { showToast } = useToast();
  const router = useRouter();
  const isSw = language === 'sw';

  const [exporting, setExporting] = useState(false);
  const [showDeleteBox, setShowDeleteBox] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [shareUsage, setShareUsage] = useState(true);

  React.useEffect(() => {
    if (!visible) return;
    void analytics.getConsent().then(setShareUsage);
  }, [visible]);

  if (!visible) return null;

  const handleDownloadData = async () => {
    if (!isSupabaseConfigured() || !isAuthenticated) return;
    setExporting(true);
    try {
      const data = await LegalConsentRepository.exportMyData();
      const jsonStr = JSON.stringify(data, null, 2);
      const filename = `mlohub-my-data-${new Date().toISOString().slice(0, 10)}.json`;
      if (Platform.OS === 'web' && typeof document !== 'undefined') {
        const blob = new Blob([jsonStr], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        a.click();
        URL.revokeObjectURL(url);
      } else {
        await Share.share({ title: filename, message: jsonStr });
      }
      showToast({
        message: translate("customer.privacySecurity.yourPersonalDataExport", isSw ? 'sw' : 'en'),
        type: 'success',
      });
    } catch (e: any) {
      const rawMsg = String(e?.message || '');
      const msg = rawMsg.includes('EXPORT_RATE_LIMITED')
        ? translate('legal.export.rateLimited', isSw ? 'sw' : 'en')
        : rawMsg || translate("customer.privacySecurity.couldNotExportData", isSw ? 'sw' : 'en');
      showToast({ message: msg, type: 'error' });
    } finally {
      setExporting(false);
    }
  };

  const handleDeleteAccount = async () => {
    if (deleteConfirmText.trim().toUpperCase() !== 'DELETE') {
      showToast({
        message: translate("customer.privacySecurity.typeDeleteToConfirm", isSw ? 'sw' : 'en'),
        type: 'error',
      });
      return;
    }
    setDeleting(true);
    try {
      const { error } = await supabase.rpc('delete_my_account_secure', { p_confirmation: 'DELETE' });
      if (error) throw error;
      showToast({
        message: translate("customer.privacySecurity.yourAccountHasBeen", isSw ? 'sw' : 'en'),
        type: 'success',
      });
      setShowDeleteBox(false);
      setDeleteConfirmText('');
      onClose();
      await logout();
    } catch (e: any) {
      showToast({ message: e?.message || (translate("customer.privacySecurity.accountDeletionFailed", isSw ? 'sw' : 'en')), type: 'error' });
    } finally {
      setDeleting(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <View>
              <Text style={styles.title}>
                {translate("customer.privacySecurity.privacyDataProtection", isSw ? 'sw' : 'en')}
              </Text>
              <Text style={styles.subtitle}>
                {translate("customer.privacySecurity.tanzaniaPdpa2022Rights", isSw ? 'sw' : 'en')}
              </Text>
            </View>
            <TouchableOpacity accessibilityLabel="Close" onPress={onClose} style={styles.closeBtn}>
              <Ionicons name="close" size={24} color={colors.textPrimary} />
            </TouchableOpacity>
          </View>

          <ScrollView style={styles.scroll} showsVerticalScrollIndicator={false}>
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                paddingVertical: Spacing.sm,
                marginBottom: Spacing.sm,
                borderBottomWidth: 1,
                borderBottomColor: colors.border,
                gap: Spacing.sm,
              }}
            >
              <View style={{ flex: 1 }}>
                <Text style={{ ...Typography.label, color: colors.textPrimary }}>
                  {translate('privacy.shareUsageTitle', isSw ? 'sw' : 'en')}
                </Text>
                <Text style={{ ...Typography.caption, color: colors.textSecondary, marginTop: 2 }}>
                  {translate('privacy.shareUsageDesc', isSw ? 'sw' : 'en')}
                </Text>
              </View>
              <Switch
                accessibilityLabel={translate('privacy.shareUsageTitle', isSw ? 'sw' : 'en')}
                value={shareUsage}
                onValueChange={(val) => {
                  setShareUsage(val);
                  void analytics.setConsent(val);
                }}
              />
            </View>
            <View style={styles.linksRow}>
              <TouchableOpacity
                style={styles.linkBtn}
                onPress={() => {
                  onClose();
                  router.push('/legal/privacy' as any);
                }}
              >
                <Ionicons name="document-text-outline" size={16} color={colors.primary} />
                <Text style={styles.linkBtnText}>{translate("customer.privacy.privacyPolicy", isSw ? 'sw' : 'en')}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.linkBtn}
                onPress={() => {
                  onClose();
                  router.push('/legal/terms' as any);
                }}
              >
                <Ionicons name="reader-outline" size={16} color={colors.primary} />
                <Text style={styles.linkBtnText}>{translate("customer.terms.termsOfService", isSw ? 'sw' : 'en')}</Text>
              </TouchableOpacity>
            </View>

            {isAuthenticated && (
              <>
                <TouchableOpacity
                  disabled={exporting}
                  style={styles.actionCard}
                  onPress={() => void handleDownloadData()}
                >
                  <Ionicons name="download-outline" size={20} color={colors.primary} />
                  <View style={styles.flex}>
                    <Text style={styles.cardTitle}>
                      {translate("customer.privacySecurity.downloadMyDataJson", isSw ? 'sw' : 'en')}
                    </Text>
                    <Text style={styles.cardDesc}>
                      {translate("customer.privacySecurity.exportYourProfileAddresses", isSw ? 'sw' : 'en')}
                    </Text>
                  </View>
                  {exporting ? <ActivityIndicator size="small" color={colors.primary} /> : null}
                </TouchableOpacity>

                <View style={[styles.dangerCard, { borderColor: colors.danger }]}>
                  <Text style={[styles.cardTitle, { color: colors.danger }]}>
                    {translate("customer.privacySecurity.deleteMyAccount", isSw ? 'sw' : 'en')}
                  </Text>
                  <Text style={styles.cardDesc}>
                    {translate("customer.privacySecurity.anonymisesYourNamePhone", isSw ? 'sw' : 'en')}
                  </Text>
                  {!showDeleteBox ? (
                    <TouchableOpacity
                      style={[styles.dangerBtn, { backgroundColor: colors.danger }]}
                      onPress={() => setShowDeleteBox(true)}
                    >
                      <Text style={[styles.dangerBtnText, { color: colors.onPrimary }]}>
                        {translate("customer.privacySecurity.continueToDeleteAccount", isSw ? 'sw' : 'en')}
                      </Text>
                    </TouchableOpacity>
                  ) : (
                    <View style={{ gap: 8, marginTop: 6 }}>
                      <TextInput
                        style={styles.input}
                        value={deleteConfirmText}
                        onChangeText={setDeleteConfirmText}
                        placeholder={translate("customer.privacySecurity.typeDeleteToConfirm2", isSw ? 'sw' : 'en')}
                        placeholderTextColor={colors.textMuted}
                        autoCapitalize="characters"
                      />
                      <TouchableOpacity
                        disabled={deleting}
                        style={[styles.dangerBtn, { backgroundColor: colors.danger }]}
                        onPress={() => void handleDeleteAccount()}
                      >
                        <Text style={[styles.dangerBtnText, { color: colors.onPrimary }]}>
                          {deleting ? '...' : translate("customer.privacySecurity.confirmDeleteAccount", isSw ? 'sw' : 'en')}
                        </Text>
                      </TouchableOpacity>
                    </View>
                  )}
                  <TouchableOpacity
                    accessibilityRole="button"
                    onPress={() => {
                      onClose();
                      void import('expo-router').then((m) => m.router.push('/account/delete' as any));
                    }}
                    style={{ marginTop: 8 }}
                  >
                    <Text style={[styles.cardDesc, { color: colors.primary, textDecorationLine: 'underline' }]}>
                      {translate('accountDelete.webLinkLabel', isSw ? 'sw' : 'en')}
                    </Text>
                  </TouchableOpacity>
                </View>
              </>
            )}

            <Button
              title={translate("customer.orders.close", isSw ? 'sw' : 'en')}
              onPress={onClose}
              variant="outline"
              size="md"
              fullWidth={true}
              style={{ marginTop: Spacing.sm }}
            />
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    backdrop: { flex: 1, backgroundColor: 'rgba(15, 23, 42, 0.5)', justifyContent: 'flex-end' },
    sheet: { backgroundColor: colors.card, borderTopLeftRadius: Radii.xl, borderTopRightRadius: Radii.xl, maxHeight: '88%', paddingBottom: 24 },
    header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: Spacing.lg, borderBottomWidth: 1, borderBottomColor: colors.divider },
    title: { fontSize: Typography.heading.fontSize, fontWeight: '700', color: colors.textPrimary },
    subtitle: { fontSize: Typography.bodySmall.fontSize, color: colors.textSecondary, marginTop: 2 },
    closeBtn: { padding: 6 },
    scroll: { padding: Spacing.lg },
    linksRow: { flexDirection: 'row', gap: 10, marginBottom: 14 },
    linkBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 10, borderRadius: Radii.md, borderWidth: 1, borderColor: colors.primary },
    linkBtnText: { fontSize: Typography.bodySmall.fontSize, fontWeight: '700', color: colors.primary },
    actionCard: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: Radii.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.appBackground, marginBottom: 12 },
    flex: { flex: 1 },
    cardTitle: { fontSize: Typography.bodySmall.fontSize, fontWeight: '800', color: colors.textPrimary },
    cardDesc: { fontSize: Typography.bodySmall.fontSize, color: colors.textSecondary, lineHeight: 18, marginTop: 2 },
    dangerCard: { borderWidth: 1, borderRadius: Radii.md, padding: 14, gap: 8, backgroundColor: colors.dangerSoft, marginBottom: 12 },
    dangerBtn: { paddingVertical: 10, borderRadius: Radii.md, alignItems: 'center', marginTop: 4 },
    dangerBtnText: { fontSize: Typography.bodySmall.fontSize, fontWeight: '800' },
    input: { borderWidth: 1, borderColor: colors.border, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, fontSize: Typography.bodySmall.fontSize, backgroundColor: colors.card, color: colors.textPrimary },
  });
