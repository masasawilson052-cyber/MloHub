import React, { useState, useMemo } from 'react';
import { View, Text, TouchableOpacity, Modal, TextInput, ScrollView, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../../context/ThemeContext';
import { useThemedStyles } from '../../../hooks/useThemedStyles';
import { ThemeColors } from '../../../theme/palettes';
import { Spacing } from '../../../theme/spacing';
import { Radii } from '../../../theme/radius';
import { Typography } from '../../../theme/typography';
import { translate } from '../../../i18n/translate';
import { formatTzs } from '../../../utils/formatters';
import { MenuItem } from '../../../types/domain';
import { Button } from '../../ui/Button';

export interface BulkPriceUpdateModalProps {
  visible: boolean;
  items: MenuItem[];
  language: 'en' | 'sw';
  isSaving?: boolean;
  onClose: () => void;
  onConfirmSave: (changes: { menuItemId: string; newPriceTzs: number }[]) => Promise<void>;
}

export const BulkPriceUpdateModal: React.FC<BulkPriceUpdateModalProps> = ({
  visible,
  items,
  language,
  isSaving = false,
  onClose,
  onConfirmSave,
}) => {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const [mode, setMode] = useState<'PERCENT' | 'FIXED'>('PERCENT');
  const [deltaText, setDeltaText] = useState('10');
  const [largeChangeAck, setLargeChangeAck] = useState(false);

  const previewRows = useMemo(() => {
    const raw = Number(deltaText);
    const validDelta = Number.isFinite(raw) ? raw : 0;
    return items.map((it) => {
      const oldPrice = Number(it.basePrice || it.priceTzs || 0);
      const computed =
        mode === 'PERCENT'
          ? Math.max(100, Math.round((oldPrice * (1 + validDelta / 100)) / 100) * 100)
          : Math.max(100, Math.round(oldPrice + validDelta));
      const pctDiff = oldPrice > 0 ? Math.abs(computed - oldPrice) / oldPrice : 0;
      return {
        id: it.id,
        name: it.nameEn || it.name,
        oldPrice,
        newPrice: computed,
        isLargeChange: pctDiff > 0.5,
      };
    });
  }, [items, mode, deltaText]);

  const hasLargeChange = previewRows.some((r) => r.isLargeChange);
  const canSubmit = previewRows.length > 0 && (!hasLargeChange || largeChangeAck) && !isSaving;

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View style={styles.header}>
            <Text style={[styles.title, { color: colors.textPrimary }]}>
              {translate('portal.menu.bulkPriceTitle', language)}
            </Text>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn} accessibilityRole="button" accessibilityLabel={translate('portalCancel', language)}>
              <Ionicons name="close" size={22} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>

          <View style={styles.modeRow}>
            {(['PERCENT', 'FIXED'] as const).map((m) => (
              <TouchableOpacity
                key={m}
                style={[
                  styles.modeChip,
                  {
                    backgroundColor: mode === m ? colors.primary : colors.surfaceInteractive,
                    borderColor: mode === m ? colors.primary : colors.border,
                  },
                ]}
                onPress={() => {
                  setMode(m);
                  setLargeChangeAck(false);
                }}
              >
                <Text style={[styles.modeText, { color: mode === m ? colors.onPrimary : colors.textPrimary }]}>
                  {translate(m === 'PERCENT' ? 'portal.menu.bulkPricePercent' : 'portal.menu.bulkPriceFixed', language)}
                </Text>
              </TouchableOpacity>
            ))}
          </View>

          <TextInput
            style={[styles.input, { color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.surfaceInteractive }]}
            value={deltaText}
            onChangeText={(v) => {
              setDeltaText(v);
              setLargeChangeAck(false);
            }}
            keyboardType="numbers-and-punctuation"
            placeholder={mode === 'PERCENT' ? '10' : '500'}
          />

          <Text style={[styles.previewLabel, { color: colors.textSecondary }]}>
            {translate('portal.menu.bulkPricePreview', language)}
          </Text>

          <ScrollView style={styles.previewList} showsVerticalScrollIndicator={false}>
            {previewRows.map((row) => (
              <View key={row.id} style={[styles.previewRow, { borderBottomColor: colors.divider }]}>
                <Text style={[styles.dishName, { color: colors.textPrimary }]} numberOfLines={1}>
                  {row.name}
                </Text>
                <Text style={[styles.priceDiff, { color: row.isLargeChange ? colors.danger : colors.primary }]}>
                  {`${formatTzs(row.oldPrice)} → ${formatTzs(row.newPrice)}`}
                </Text>
              </View>
            ))}
          </ScrollView>

          {hasLargeChange && (
            <TouchableOpacity
              style={[styles.warnBox, { backgroundColor: colors.dangerSoft, borderColor: colors.danger }]}
              onPress={() => setLargeChangeAck((prev) => !prev)}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: largeChangeAck }}
            >
              <Ionicons
                name={largeChangeAck ? 'checkbox' : 'square-outline'}
                size={20}
                color={colors.danger}
              />
              <Text style={[styles.warnText, { color: colors.danger }]}>
                {translate('portal.menu.bulkPriceLargeWarn', language)}
              </Text>
            </TouchableOpacity>
          )}

          <Button
            title={translate('portal.menu.bulkPriceApply', language)}
            onPress={() =>
              void onConfirmSave(
                previewRows.map((r) => ({ menuItemId: r.id, newPriceTzs: r.newPrice }))
              )
            }
            disabled={!canSubmit}
            loading={isSaving}
            variant="primary"
            size="md"
          />
        </View>
      </View>
    </Modal>
  );
};

const createStyles = (_colors: ThemeColors) =>
  StyleSheet.create({
    overlay: { flex: 1, backgroundColor: 'rgba(15, 23, 42, 0.5)', justifyContent: 'center', padding: Spacing.md },
    card: { borderRadius: Radii.xl, borderWidth: 1, padding: Spacing.lg, gap: Spacing.sm, maxHeight: '85%' },
    header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    title: { fontSize: Typography.H3.fontSize, fontWeight: '800' },
    closeBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
    modeRow: { flexDirection: 'row', gap: Spacing.xs },
    modeChip: { flex: 1, minHeight: 44, borderRadius: Radii.md, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
    modeText: { fontSize: Typography.bodySmall.fontSize, fontWeight: '700' },
    input: { borderWidth: 1, borderRadius: Radii.md, paddingHorizontal: 14, paddingVertical: 10, fontSize: Typography.body.fontSize, fontWeight: '700' },
    previewLabel: { fontSize: Typography.caption.fontSize, fontWeight: '700' },
    previewList: { maxHeight: 220 },
    previewRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 8, borderBottomWidth: 1, gap: 8 },
    dishName: { flex: 1, fontSize: Typography.bodySmall.fontSize, fontWeight: '600' },
    priceDiff: { fontSize: Typography.caption.fontSize, fontWeight: '800' },
    warnBox: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: Spacing.sm, borderRadius: Radii.md, borderWidth: 1 },
    warnText: { flex: 1, fontSize: Typography.caption.fontSize, fontWeight: '700' },
  });
