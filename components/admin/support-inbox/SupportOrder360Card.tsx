import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useThemedStyles } from '../../../hooks/useThemedStyles';
import { ThemeColors } from '../../../theme/palettes';
import { Spacing } from '../../../theme/spacing';
import { Typography } from '../../../theme/typography';
import { useLanguage } from '../../../context/LanguageContext';
import { Card } from '../../ui/Card';
import { Badge } from '../../ui/Badge';
import { Button } from '../../ui/Button';
import { formatDateTime, formatMoney } from '../../../utils/format';
import { Order360Payload } from '../../../repositories/supportInbox.repository';

interface SupportOrder360CardProps {
  order360: Order360Payload | null;
  onRequestRefund: () => void;
  onNudge: () => void;
  onCancelOrder: () => void;
}

export function SupportOrder360Card({
  order360,
  onRequestRefund,
  onNudge,
  onCancelOrder,
}: SupportOrder360CardProps) {
  const { t, language } = useLanguage();
  const styles = useThemedStyles(createStyles);

  return (
    <Card style={styles.sectionCard}>
      <Text style={styles.sectionTitle}>{t('admin.supportInbox.order360Title')}</Text>
      {!order360 ? (
        <Text style={styles.metaText}>{t('admin.supportInbox.noOrderLinked')}</Text>
      ) : (
        <View style={styles.order360Body}>
          <View style={styles.rowBetween}>
            <Text style={styles.boldText}>
              {`#${order360.order.order_number} · ${order360.restaurant?.name || '-'}`}
            </Text>
            <Badge label={order360.order.status} variant="info" />
          </View>
          <Text style={styles.metaText}>
            {`${order360.order.payment_method} (${order360.order.payment_status}) · ${formatMoney(order360.order.total_tzs)} · ${formatDateTime(order360.order.created_at, language)}`}
          </Text>
          <Text style={styles.subLabel}>
            {t('admin.supportInbox.orderItems', { count: String(order360.items.length) })}
          </Text>
          {order360.items.map((it, idx) => (
            <Text key={`${it.name}-${idx}`} style={styles.metaText}>
              {`${it.quantity} x ${it.name} · ${formatMoney(it.total_price_tzs)}`}
            </Text>
          ))}
          <View style={styles.actionRow}>
            <Button title={t('admin.supportInbox.requestRefund')} size="sm" variant="secondary" onPress={onRequestRefund} />
            <Button title={t('admin.supportInbox.nudgeRestaurant')} size="sm" variant="tertiary" onPress={onNudge} />
            <Button title={t('admin.supportInbox.cancelOrder')} size="sm" variant="destructive" onPress={onCancelOrder} />
          </View>
        </View>
      )}
    </Card>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    sectionCard: { padding: Spacing.md, gap: Spacing.sm },
    sectionTitle: { ...Typography.heading, color: colors.textPrimary },
    rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: Spacing.xs, flexWrap: 'wrap' },
    subLabel: { ...Typography.label, color: colors.textSecondary },
    boldText: { ...Typography.body, fontWeight: '600', color: colors.textPrimary },
    metaText: { ...Typography.caption, color: colors.textSecondary },
    actionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.xs, marginTop: Spacing.xs },
    order360Body: { gap: Spacing.xs },
  });
