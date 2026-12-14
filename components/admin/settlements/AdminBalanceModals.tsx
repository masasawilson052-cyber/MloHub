import React, { useMemo } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Modal, TextInput } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../../context/ThemeContext';
import { ThemeColors } from '../../../theme/palettes';
import { Typography } from '../../../theme/typography';
import { translate } from '../../../i18n/translate';
import { AdminRestaurantBalanceRow } from '../../../repositories/restaurantBalance.repository';
import { RestaurantStatementPanel } from '../../restaurant/earnings/RestaurantStatementPanel';

interface Props {
  language: 'en' | 'sw';
  busy: boolean;
  statementTarget: AdminRestaurantBalanceRow | null;
  adjTarget: AdminRestaurantBalanceRow | null;
  adjDirection: 'CREDIT_RESTAURANT' | 'DEBIT_RESTAURANT';
  adjAmount: string;
  adjReason: string;
  onCloseStatement: () => void;
  onCloseAdj: () => void;
  onChangeAdjDirection: (dir: 'CREDIT_RESTAURANT' | 'DEBIT_RESTAURANT') => void;
  onChangeAdjAmount: (val: string) => void;
  onChangeAdjReason: (val: string) => void;
  onSubmitAdj: () => void;
}

export const AdminBalanceModals: React.FC<Props> = ({
  language,
  busy,
  statementTarget,
  adjTarget,
  adjDirection,
  adjAmount,
  adjReason,
  onCloseStatement,
  onCloseAdj,
  onChangeAdjDirection,
  onChangeAdjAmount,
  onChangeAdjReason,
  onSubmitAdj,
}) => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  return (
    <>
      <Modal visible={Boolean(statementTarget)} animationType="slide" onRequestClose={onCloseStatement}>
        <View style={styles.modalShell}>
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle}>{statementTarget?.restaurant_name}</Text>
            <TouchableOpacity
              accessibilityLabel={translate('admin.balances.cancel', language)}
              onPress={onCloseStatement}
            >
              <Ionicons name="close" size={24} color={colors.textPrimary} />
            </TouchableOpacity>
          </View>
          {statementTarget ? (
            <RestaurantStatementPanel
              restaurantId={statementTarget.restaurant_id}
              restaurantName={statementTarget.restaurant_name}
              language={language}
            />
          ) : null}
        </View>
      </Modal>

      <Modal visible={Boolean(adjTarget)} transparent animationType="fade" onRequestClose={onCloseAdj}>
        <View style={styles.dialogBackdrop}>
          <View style={styles.dialogCard}>
            <Text style={styles.modalTitle}>{adjTarget?.restaurant_name}</Text>
            <View style={styles.btnPair}>
              {(['CREDIT_RESTAURANT', 'DEBIT_RESTAURANT'] as const).map((dir) => (
                <TouchableOpacity
                  key={dir}
                  style={[styles.sortChip, adjDirection === dir && styles.sortChipActive]}
                  onPress={() => onChangeAdjDirection(dir)}
                >
                  <Text style={[styles.sortChipText, adjDirection === dir && styles.sortChipTextActive]}>
                    {dir === 'CREDIT_RESTAURANT'
                      ? translate('admin.balances.creditRestaurant', language)
                      : translate('admin.balances.debitRestaurant', language)}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
            <TextInput
              style={styles.input}
              keyboardType="numeric"
              placeholder={translate('admin.balances.amountLabel', language)}
              placeholderTextColor={colors.textMuted}
              value={adjAmount}
              onChangeText={onChangeAdjAmount}
            />
            <TextInput
              style={styles.input}
              placeholder={translate('admin.balances.reasonLabel', language)}
              placeholderTextColor={colors.textMuted}
              value={adjReason}
              onChangeText={onChangeAdjReason}
            />
            <View style={styles.btnPair}>
              <TouchableOpacity style={styles.rejectBtn} onPress={onCloseAdj}>
                <Text style={styles.rejectText}>{translate('admin.balances.cancel', language)}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.approveBtn} disabled={busy} onPress={onSubmitAdj}>
                <Text style={styles.approveText}>{translate('admin.balances.submitRequest', language)}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    modalShell: { flex: 1, backgroundColor: colors.appBackground, padding: 16 },
    modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
    modalTitle: { fontSize: Typography.heading3.fontSize, fontWeight: '800', color: colors.textPrimary },
    dialogBackdrop: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'center', padding: 20 },
    dialogCard: { backgroundColor: colors.card, borderRadius: 14, padding: 18, gap: 12 },
    btnPair: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
    sortChip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card },
    sortChipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
    sortChipText: { fontSize: Typography.caption.fontSize, fontWeight: '700', color: colors.textSecondary },
    sortChipTextActive: { color: colors.white },
    approveBtn: { backgroundColor: colors.success, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8 },
    approveText: { color: colors.white, fontSize: Typography.caption.fontSize, fontWeight: '700' },
    rejectBtn: { backgroundColor: colors.appBackground, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8 },
    rejectText: { color: colors.textPrimary, fontSize: Typography.caption.fontSize, fontWeight: '700' },
    input: { borderWidth: 1, borderColor: colors.border, borderRadius: 8, padding: 10, color: colors.textPrimary, backgroundColor: colors.appBackground },
  });
