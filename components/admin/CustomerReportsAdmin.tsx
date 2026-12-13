import { Typography } from '../../theme/typography';
import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  Modal,
  ActivityIndicator,
} from 'react-native';
import { DataReport, DataReportStatus } from '../../types/domain';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { useToast } from '../../context/ToastContext';
import { translate } from '../../i18n/translate';

interface CustomerReportsAdminProps {
  reports: DataReport[];
  onResolveReport: (
    reportId: string,
    status: 'RESOLVED' | 'REJECTED' | 'INVESTIGATING',
    resolutionNotes?: string
  ) => Promise<void>;
  language?: 'en' | 'sw';
}

export const CustomerReportsAdmin: React.FC<CustomerReportsAdminProps> = ({
  reports,
  onResolveReport,
}) => {
  const { colors } = useTheme();
  const { language, t } = useLanguage();
  const { showToast } = useToast();
  const isSw = language === 'sw';

  const [statusFilter, setStatusFilter] = useState<'ALL' | DataReportStatus>('OPEN');
  const [searchQuery, setSearchQuery] = useState('');
  const [selected, setSelected] = useState<DataReport | null>(null);
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);

  const filtered = reports.filter((r) => {
    if (statusFilter !== 'ALL' && r.status !== statusFilter) return false;
    const q = searchQuery.toLowerCase().trim();
    if (!q) return true;
    return (
      String(r.restaurantName || '').toLowerCase().includes(q) ||
      String(r.message || '').toLowerCase().includes(q)
    );
  });

  const handleUpdate = async (status: 'RESOLVED' | 'REJECTED' | 'INVESTIGATING') => {
    if (!selected) return;
    setBusy(true);
    try {
      await onResolveReport(selected.id, status, notes.trim() || undefined);
      showToast({ message: t('adminActionSuccess'), type: 'success' });
      setSelected(null);
      setNotes('');
    } catch (e: any) {
      showToast({ message: e?.message || t('adminActionFailed'), type: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const statuses: ('ALL' | DataReportStatus)[] = ['OPEN', 'INVESTIGATING', 'RESOLVED', 'REJECTED', 'ALL'];

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.appBackground }}
      contentContainerStyle={styles.content}
    >
      <Text style={[styles.title, { color: colors.textPrimary }]}>{t('adminTabReports')}</Text>
      <TextInput
        style={[styles.input, { backgroundColor: colors.card, borderColor: colors.border, color: colors.textPrimary }]}
        value={searchQuery}
        onChangeText={setSearchQuery}
        placeholder={translate("admin.customerReportsAdmin.searchReports", isSw ? 'sw' : 'en')}
        placeholderTextColor={colors.inputPlaceholder}
      />
      <View style={styles.chipRow}>
        {statuses.map((st) => (
          <TouchableOpacity
            key={st}
            style={[styles.chip, { backgroundColor: statusFilter === st ? colors.primary : colors.card, borderColor: colors.border }]}
            onPress={() => setStatusFilter(st)}
          >
            <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '800', color: statusFilter === st ? colors.onPrimary : colors.textPrimary }}>{st}</Text>
          </TouchableOpacity>
        ))}
      </View>

      {filtered.length === 0 ? (
        <Text style={{ color: colors.textSecondary, textAlign: 'center', padding: 24 }}>
          {translate("admin.customerReportsAdmin.noReportsMatchingFilter", isSw ? 'sw' : 'en')}
        </Text>
      ) : (
        filtered.map((r) => (
          <TouchableOpacity
            key={r.id}
            style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}
            onPress={() => { setSelected(r); setNotes(r.resolutionNotes || ''); }}
          >
            <View style={styles.rowTop}>
              <Text style={{ fontWeight: '800', color: colors.textPrimary, flex: 1 }}>
                {r.restaurantName || r.reportType}
              </Text>
              <Text style={{ fontWeight: '800', fontSize: Typography.caption.fontSize, color: r.status === 'OPEN' ? colors.danger : colors.success }}>
                {r.status}
              </Text>
            </View>
            <Text style={{ color: colors.textSecondary, fontSize: Typography.bodySmall.fontSize }}>{r.message}</Text>
          </TouchableOpacity>
        ))
      )}

      <Modal visible={Boolean(selected)} transparent animationType="fade" onRequestClose={() => setSelected(null)}>
        <View style={styles.backdrop}>
          <View style={[styles.modalCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Text style={[styles.title, { fontSize: Typography.body.fontSize, color: colors.textPrimary }]}>
              {selected?.restaurantName || t('adminTabReports')}
            </Text>
            <Text style={{ color: colors.textSecondary, fontSize: Typography.bodySmall.fontSize }}>{selected?.message}</Text>
            <TextInput
              style={[styles.input, { minHeight: 70, backgroundColor: colors.inputBackground, borderColor: colors.border, color: colors.textPrimary }]}
              value={notes}
              onChangeText={setNotes}
              multiline
              placeholder={translate("admin.customerReportsAdmin.resolutionNotes", isSw ? 'sw' : 'en')}
              placeholderTextColor={colors.inputPlaceholder}
            />
            {busy ? (
              <ActivityIndicator color={colors.primary} />
            ) : (
              <View style={styles.chipRow}>
                <TouchableOpacity style={[styles.btn, { backgroundColor: colors.success }]} onPress={() => handleUpdate('RESOLVED')}>
                  <Text style={styles.btnText}>{translate("admin.customerReportsAdmin.resolve", isSw ? 'sw' : 'en')}</Text>
                </TouchableOpacity>
                <TouchableOpacity style={[styles.btn, { backgroundColor: colors.warning }]} onPress={() => handleUpdate('INVESTIGATING')}>
                  <Text style={styles.btnText}>{translate("admin.customerReportsAdmin.investigate", isSw ? 'sw' : 'en')}</Text>
                </TouchableOpacity>
                <TouchableOpacity style={[styles.btn, { backgroundColor: colors.danger }]} onPress={() => handleUpdate('REJECTED')}>
                  <Text style={styles.btnText}>{translate("admin.reviewDecision.reject", isSw ? 'sw' : 'en')}</Text>
                </TouchableOpacity>
                <TouchableOpacity style={[styles.btnOutline, { borderColor: colors.border }]} onPress={() => setSelected(null)}>
                  <Text style={{ color: colors.textPrimary, fontWeight: '700' }}>{t('adminCancel')}</Text>
                </TouchableOpacity>
              </View>
            )}
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  content: { padding: 16, gap: 12, paddingBottom: 40 },
  title: { fontSize: Typography.heading.fontSize, fontWeight: '900' },
  input: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, fontSize: Typography.bodySmall.fontSize },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { borderWidth: 1, borderRadius: 99, paddingHorizontal: 10, paddingVertical: 6 },
  card: { borderWidth: 1, borderRadius: 10, padding: 12, gap: 6 },
  rowTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', padding: 16 },
  modalCard: { borderWidth: 1, borderRadius: 14, padding: 16, gap: 12 },
  btn: { paddingHorizontal: 12, paddingVertical: 9, borderRadius: 8 },
  btnText: { fontSize: Typography.bodySmall.fontSize, fontWeight: '800' },
  btnOutline: { paddingHorizontal: 12, paddingVertical: 9, borderRadius: 8, borderWidth: 1 },
});
