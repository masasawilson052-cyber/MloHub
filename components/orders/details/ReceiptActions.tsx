import React, { useState } from 'react';
import { Platform, Share, StyleSheet, View } from 'react-native';
import { Order } from '../../../types/domain';
import { useLanguage } from '../../../context/LanguageContext';
import { useToast } from '../../../context/ToastContext';
import { ReceiptsRepository } from '../../../repositories/receipts.repository';
import { buildReceiptHtml } from '../../../utils/receiptHtml';
import { formatShareableReceiptText } from '../../../services/orders/receiptFormatter';
import { Spacing } from '../../../theme/spacing';
import { Button } from '../../ui/Button';

export interface ReceiptActionsProps {
  order: Order;
  onReportProblem: () => void;
  onReorderThis: () => void;
}

export const ReceiptActions: React.FC<ReceiptActionsProps> = ({
  order,
  onReportProblem,
  onReorderThis,
}) => {
  const { t, language } = useLanguage();
  const { showToast } = useToast();
  const [downloading, setDownloading] = useState(false);

  const handleDownload = async () => {
    if (downloading) return;
    setDownloading(true);
    try {
      const rec = await ReceiptsRepository.getReceipt({ orderId: order.id }).catch(() => null);
      const html = rec ? buildReceiptHtml(rec, language) : null;

      if (Platform.OS === 'web' && typeof window !== 'undefined') {
        if (html) {
          const w = window.open('', '_blank', 'width=640,height=800');
          if (w) {
            w.document.open();
            w.document.write(html);
            w.document.close();
            w.focus();
            w.print();
            return;
          }
        }
        window.print?.();
        return;
      }

      const fallbackText = formatShareableReceiptText(order, language);
      await Share.share({
        title: `#${order.orderNumber}`,
        message: html ? `${fallbackText}\n\n${html}` : fallbackText,
      });
      showToast(t('orderDetailReceiptShared'), 'success');
    } catch {
      // ignore user cancel
    } finally {
      setDownloading(false);
    }
  };

  return (
    <View style={styles.wrap}>
      <Button
        title={t('orderDetailDownloadReceipt')}
        onPress={() => void handleDownload()}
        loading={downloading}
        fullWidth
      />
      <Button
        title={t('orderDetailReorderThis')}
        variant="secondary"
        onPress={onReorderThis}
        fullWidth
      />
      <Button
        title={t('orderDetailReportProblem')}
        variant="outline"
        onPress={onReportProblem}
        fullWidth
      />
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: {
    gap: Spacing.sm,
  },
});
