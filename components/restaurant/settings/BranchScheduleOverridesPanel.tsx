import React, { useEffect, useState, useCallback } from 'react';
import { View, Text, TextInput, TouchableOpacity, Switch, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../../context/ThemeContext';
import { useThemedStyles } from '../../../hooks/useThemedStyles';
import { useToast } from '../../../context/ToastContext';
import { ThemeColors } from '../../../theme/palettes';
import { Spacing } from '../../../theme/spacing';
import { Radii } from '../../../theme/radius';
import { Typography } from '../../../theme/typography';
import { translate } from '../../../i18n/translate';
import { Button } from '../../ui/Button';
import {
  MenuOperationsRepository,
  BranchScheduleOverride,
} from '../../../repositories/menuOperations.repository';

export interface BranchScheduleOverridesPanelProps {
  branchId: string;
  language: 'en' | 'sw';
}

export const BranchScheduleOverridesPanel: React.FC<BranchScheduleOverridesPanelProps> = ({
  branchId,
  language,
}) => {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const { showToast } = useToast();

  const [overrides, setOverrides] = useState<BranchScheduleOverride[]>([]);
  const [dateStr, setDateStr] = useState('');
  const [label, setLabel] = useState('');
  const [isClosed, setIsClosed] = useState(true);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    if (!branchId) return;
    const rows = await MenuOperationsRepository.listBranchScheduleOverrides(branchId);
    setOverrides(rows);
  }, [branchId]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSave = async () => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr.trim())) {
      showToast({ message: translate('portal.schedule.dateLabel', language), type: 'error' });
      return;
    }
    setSaving(true);
    try {
      await MenuOperationsRepository.upsertBranchScheduleOverride({
        branchId,
        overrideDate: dateStr.trim(),
        label: label.trim() || 'Holiday',
        isClosed,
      });
      setDateStr('');
      setLabel('');
      await load();
      showToast({ message: translate('portal.schedule.addBtn', language), type: 'success' });
    } catch (err: any) {
      showToast({ message: err?.message || 'Error', type: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await MenuOperationsRepository.deleteBranchScheduleOverride(id);
      await load();
    } catch (err: any) {
      showToast({ message: err?.message || 'Error', type: 'error' });
    }
  };

  return (
    <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <View style={styles.headerRow}>
        <Ionicons name="calendar-outline" size={20} color={colors.primary} />
        <View style={{ flex: 1 }}>
          <Text style={[styles.title, { color: colors.textPrimary }]}>
            {translate('portal.schedule.title', language)}
          </Text>
          <Text style={[styles.sub, { color: colors.textSecondary }]}>
            {translate('portal.schedule.subtitle', language)}
          </Text>
        </View>
      </View>

      <View style={styles.formRow}>
        <TextInput
          style={[styles.input, { color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.surfaceInteractive }]}
          value={dateStr}
          onChangeText={setDateStr}
          placeholder="2026-12-25"
        />
        <TextInput
          style={[styles.input, { flex: 1.5, color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.surfaceInteractive }]}
          value={label}
          onChangeText={setLabel}
          placeholder={translate('portal.schedule.reasonLabel', language)}
        />
      </View>

      <View style={styles.switchRow}>
        <Text style={[styles.switchLabel, { color: colors.textPrimary }]}>
          {translate('portal.schedule.closedAllDay', language)}
        </Text>
        <Switch value={isClosed} onValueChange={setIsClosed} />
      </View>

      <Button
        title={translate('portal.schedule.addBtn', language)}
        onPress={handleSave}
        loading={saving}
        variant="primary"
        size="sm"
      />

      {overrides.length === 0 ? (
        <Text style={[styles.empty, { color: colors.textMuted }]}>
          {translate('portal.schedule.empty', language)}
        </Text>
      ) : (
        overrides.map((ovr) => (
          <View key={ovr.id} style={[styles.row, { borderTopColor: colors.divider }]}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.rowTitle, { color: colors.textPrimary }]}>
                {`${ovr.overrideDate} · ${ovr.label}`}
              </Text>
              <Text style={[styles.rowSub, { color: colors.textSecondary }]}>
                {ovr.isClosed
                  ? translate('portal.schedule.closedAllDay', language)
                  : `${ovr.openTime || ''} - ${ovr.closeTime || ''}`}
              </Text>
            </View>
            <TouchableOpacity onPress={() => void handleDelete(ovr.id)} style={styles.delBtn} accessibilityRole="button" accessibilityLabel={translate('portalDelete', language)}>
              <Ionicons name="trash-outline" size={18} color={colors.danger} />
            </TouchableOpacity>
          </View>
        ))
      )}
    </View>
  );
};

const createStyles = (_colors: ThemeColors) =>
  StyleSheet.create({
    card: { padding: Spacing.md, borderRadius: Radii.lg, borderWidth: 1, gap: Spacing.sm, marginTop: Spacing.md },
    headerRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
    title: { fontSize: Typography.body.fontSize, fontWeight: '800' },
    sub: { fontSize: Typography.caption.fontSize },
    formRow: { flexDirection: 'row', gap: Spacing.xs },
    input: { flex: 1, borderWidth: 1, borderRadius: Radii.md, paddingHorizontal: 10, paddingVertical: 8, fontSize: Typography.bodySmall.fontSize },
    switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    switchLabel: { fontSize: Typography.bodySmall.fontSize, fontWeight: '600' },
    empty: { fontSize: Typography.caption.fontSize, marginTop: 4 },
    row: { flexDirection: 'row', alignItems: 'center', paddingTop: Spacing.xs, borderTopWidth: 1, gap: Spacing.xs },
    rowTitle: { fontSize: Typography.bodySmall.fontSize, fontWeight: '700' },
    rowSub: { fontSize: Typography.caption.fontSize },
    delBtn: { padding: 8 },
  });
