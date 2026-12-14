import React, { useMemo } from 'react';
import { View, Text, TouchableOpacity, Modal, ScrollView, StyleSheet, Platform, Share } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../context/ThemeContext';
import { ThemeColors } from '../../theme/palettes';
import { Typography } from '../../theme/typography';
import { translate } from '../../i18n/translate';
import { formatDateOnly, formatDateTime, formatMoney } from '../../utils/format';
import { buildReceiptHtml, CustomerReceiptRecord } from '../../utils/receiptHtml';

interface Props {
  visible: boolean;
  receipt: CustomerReceiptRecord | null;
  fallbackOrderDate?: string | null;
  language: 'en' | 'sw';
  onClose: () => void;
}

const RECEIPTS_ROLLOUT_DATE_ISO = '2026-12-14T00:00:00Z';

export const PaymentReceiptModal: React.FC<Props> = ({
  visible,
  receipt,
  fallbackOrderDate,
  language,
  onClose,
}) => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const handleShareOrPrint = async () => {
    if (!receipt) return;
    const html = buildReceiptHtml(receipt, language);
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      const win = window.open('', '_blank', 'width=640,height=760');
      if (win) {
        win.document.open();
        win.document.write(html);
        win.document.close();
        win.focus();
        win.print();
        return;
      }
    }
    try {
      await Share.share({
        title: `${translate('payments.receipt.title', language)} — ${receipt.receipt_number}`,
        message: html,
      });
    } catch {
      // Dismissed
    }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <Text style={styles.title}>{translate('payments.receipt.title', language)}</Text>
              {receipt ? <Text style={styles.receiptNo}>{receipt.receipt_number}</Text> : null}
            </View>
            <TouchableOpacity accessibilityLabel={translate('admin.balances.cancel', language)} onPress={onClose}>
              <Ionicons name="close" size={24} color={colors.textPrimary} />
            </TouchableOpacity>
          </View>

          <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
            {!receipt ? (
              <View style={styles.noticeBox}>
                <Ionicons name="document-text-outline" size={24} color={colors.textMuted} />
                <Text style={styles.noticeText}>
                  {translate('payments.receipt.unavailableBefore', language, {
                    date: formatDateOnly(fallbackOrderDate || RECEIPTS_ROLLOUT_DATE_ISO, language),
                  })}
                </Text>
              </View>
            ) : (
              <>
                <View style={styles.notTaxBadge}>
                  <Text style={styles.notTaxText}>{translate('payments.receipt.notTaxInvoice', language)}</Text>
                </View>

                <View style={styles.section}>
                  <Text style={styles.muted}>{translate('payments.receipt.sellerLabel', language)}</Text>
                  <Text style={styles.strong}>{receipt.restaurant_name}</Text>
                  {receipt.restaurant_tin ? (
                    <Text style={styles.muted}>
                      {translate('payments.receipt.tin', language, { tin: receipt.restaurant_tin })}
                    </Text>
                  ) : null}
                </View>

                <View style={styles.section}>
                  {(receipt.items_snapshot || []).map((item, idx) => (
                    <View key={`${item.name}-${idx}`} style={styles.row}>
                      <Text style={styles.rowLabel}>{`${item.name} x${item.quantity}`}</Text>
                      <Text style={styles.rowVal}>{formatMoney(item.total_price_tzs)}</Text>
                    </View>
                  ))}
                  <View style={styles.row}>
                    <Text style={styles.rowLabel}>{translate('payments.receipt.subtotal', language)}</Text>
                    <Text style={styles.rowVal}>{formatMoney(receipt.subtotal_tzs)}</Text>
                  </View>
                  <View style={styles.row}>
                    <Text style={styles.rowLabel}>{translate('payments.receipt.deliveryFee', language)}</Text>
                    <Text style={styles.rowVal}>{formatMoney(receipt.delivery_fee_tzs)}</Text>
                  </View>
                  <View style={styles.row}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.rowLabel}>{translate('payments.receipt.serviceFee', language)}</Text>
                      <Text style={styles.muted}>
                        {translate('payments.receipt.platformFeeSeller', language, { name: receipt.platform_name })}
                      </Text>
                      {receipt.platform_tin ? (
                        <Text style={styles.muted}>
                          {translate('payments.receipt.tin', language, { tin: receipt.platform_tin })}
                        </Text>
                      ) : null}
                    </View>
                    <Text style={styles.rowVal}>{formatMoney(receipt.service_fee_tzs)}</Text>
                  </View>
                  <View style={[styles.row, styles.totalRow]}>
                    <Text style={styles.totalLabel}>{translate('payments.receipt.total', language)}</Text>
                    <Text style={styles.totalVal}>{formatMoney(receipt.total_tzs)}</Text>
                  </View>
                </View>

                <View style={styles.section}>
                  <View style={styles.row}>
                    <Text style={styles.muted}>{translate('payments.receipt.method', language)}</Text>
                    <Text style={styles.rowVal}>{receipt.payment_method}</Text>
                  </View>
                  {receipt.masked_payer_phone ? (
                    <View style={styles.row}>
                      <Text style={styles.muted}>{translate('payments.receipt.payerPhone', language)}</Text>
                      <Text style={styles.rowVal}>{receipt.masked_payer_phone}</Text>
                    </View>
                  ) : null}
                  {receipt.provider_reference ? (
                    <View style={styles.row}>
                      <Text style={styles.muted}>{translate('payments.receipt.providerRef', language)}</Text>
                      <Text style={styles.rowVal}>{receipt.provider_reference}</Text>
                    </View>
                  ) : null}
                  <View style={styles.row}>
                    <Text style={styles.muted}>{translate('payments.receipt.dateTime', language)}</Text>
                    <Text style={styles.rowVal}>{formatDateTime(receipt.issued_at, language)}</Text>
                  </View>
                </View>

                <TouchableOpacity style={styles.shareBtn} onPress={handleShareOrPrint}>
                  <Ionicons name="print-outline" size={18} color={colors.white} />
                  <Text style={styles.shareText}>{translate('payments.receipt.sharePdf', language)}</Text>
                </TouchableOpacity>
              </>
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    backdrop: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'flex-end' },
    sheet: { backgroundColor: colors.card, borderTopLeftRadius: 18, borderTopRightRadius: 18, maxHeight: '88%', padding: 18 },
    header: { flexDirection: 'row', alignItems: 'center', marginBottom: 12 },
    title: { fontSize: Typography.heading3.fontSize, fontWeight: '800', color: colors.textPrimary },
    receiptNo: { fontSize: Typography.caption.fontSize, fontWeight: '700', color: colors.textSecondary, marginTop: 2 },
    body: { gap: 12, paddingBottom: 24 },
    notTaxBadge: { alignSelf: 'flex-start', backgroundColor: colors.warningSoft, borderRadius: 6, paddingHorizontal: 10, paddingVertical: 4 },
    notTaxText: { fontSize: Typography.caption.fontSize, fontWeight: '700', color: colors.warning },
    section: { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 10, gap: 6 },
    muted: { fontSize: Typography.metadata.fontSize, color: colors.textSecondary },
    strong: { fontSize: Typography.body.fontSize, fontWeight: '800', color: colors.textPrimary },
    row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 },
    rowLabel: { fontSize: Typography.bodySmall.fontSize, color: colors.textPrimary, flex: 1 },
    rowVal: { fontSize: Typography.bodySmall.fontSize, fontWeight: '700', color: colors.textPrimary },
    totalRow: { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 8, marginTop: 4 },
    totalLabel: { fontSize: Typography.body.fontSize, fontWeight: '800', color: colors.textPrimary },
    totalVal: { fontSize: Typography.body.fontSize, fontWeight: '800', color: colors.primary },
    shareBtn: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 8, backgroundColor: colors.primary, borderRadius: 10, paddingVertical: 12, marginTop: 6 },
    shareText: { color: colors.white, fontSize: Typography.bodySmall.fontSize, fontWeight: '800' },
    noticeBox: { alignItems: 'center', padding: 24, gap: 10 },
    noticeText: { fontSize: Typography.bodySmall.fontSize, color: colors.textSecondary, textAlign: 'center' },
  });
