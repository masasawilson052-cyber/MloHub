import React, { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, ActivityIndicator, Platform } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../../context/ThemeContext';
import { useThemedStyles } from '../../../hooks/useThemedStyles';
import { useLanguage } from '../../../context/LanguageContext';
import { formatTzs } from '../../../config/platformFees';
import { translate } from '../../../i18n/translate';
import { invoicingReportsRepository } from '../../../repositories/invoicingReports.repository';
import {
  buildCommissionInvoiceHtml,
  CommissionInvoiceRecord,
  getCommissionInvoiceStatusKey,
} from '../../../utils/commissionInvoiceHtml';
import { createAdminMoneyOutStyles } from '../../admin/settlements/AdminMoneyOutStyles';

interface CommissionInvoicesCardProps {
  restaurantId: string;
}

export const CommissionInvoicesCard: React.FC<CommissionInvoicesCardProps> = ({ restaurantId }) => {
  const { colors } = useTheme();
  const styles = useThemedStyles(createAdminMoneyOutStyles);
  const { language } = useLanguage();
  const [invoices, setInvoices] = useState<CommissionInvoiceRecord[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    invoicingReportsRepository
      .getRestaurantInvoices(restaurantId, 12)
      .then((rows) => {
        if (active) setInvoices(rows);
      })
      .catch(() => {
        if (active) setInvoices([]);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [restaurantId]);

  const handlePrint = (inv: CommissionInvoiceRecord) => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const html = buildCommissionInvoiceHtml(inv, language);
    const win = window.open('', '_blank', 'width=840,height=900');
    if (!win) return;
    win.document.open();
    win.document.write(html);
    win.document.close();
    win.focus();
    win.print();
  };

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  return (
    <View style={styles.card}>
      <Text style={styles.sectionTitle}>{translate('invoicing.restaurantTitle', language)}</Text>
      {invoices.length === 0 ? (
        <Text style={styles.emptyText}>{translate('invoicing.empty', language)}</Text>
      ) : (
        invoices.map((inv) => {
          const statusKey = getCommissionInvoiceStatusKey(inv.status);
          return (
            <View key={inv.id} style={styles.rowItem}>
              <View style={styles.rowMain}>
                <Text style={styles.rowTitle}>
                  {`${inv.invoice_number} · ${translate(statusKey, language)}`}
                </Text>
                <Text style={styles.rowMeta}>
                  {`${inv.period_start.slice(0, 10)} – ${inv.period_end.slice(0, 10)} · ${
                    inv.vat_registered
                      ? translate('invoicing.vatRegistered', language, {
                          vrn: inv.vat_number || '',
                          rate: Math.round(inv.vat_rate_bps / 100),
                        })
                      : translate('invoicing.notVatRegistered', language)
                  }`}
                </Text>
                <Text style={styles.rowMeta}>
                  {`${translate('invoicing.nettedLabel', language, { amount: formatTzs(inv.amount_netted_tzs) })} · ${translate('invoicing.balanceDueLabel', language, { amount: formatTzs(inv.balance_due_tzs) })}`}
                </Text>
              </View>
              <TouchableOpacity style={styles.secondaryBtn} onPress={() => handlePrint(inv)}>
                <Ionicons name="print-outline" size={16} color={colors.textPrimary} />
                <Text style={styles.secondaryBtnText}>{translate('invoicing.printPdf', language)}</Text>
              </TouchableOpacity>
            </View>
          );
        })
      )}
    </View>
  );
};
