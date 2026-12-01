import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Typography } from '../../theme/typography';
import { useTheme } from '../../context/ThemeContext';
import { Button } from '../ui/Button';
import { Badge } from '../ui/Badge';
import { RestaurantQuote } from '../../types/domain';
import { formatTzs } from '../../utils/formatters';

export interface QuoteCardProps {
  quote: RestaurantQuote;
  isLocking: boolean;
  onAccept: (quote: RestaurantQuote) => void;
  language: 'en' | 'sw';
}

export const QuoteCard: React.FC<QuoteCardProps> = ({
  quote,
  isLocking,
  onAccept,
  language,
}) => {
  const { colors } = useTheme();

  const isAccepted = quote.status === 'ACCEPTED';
  const isSuperseded = quote.status === 'SUPERSEDED';
  const isExpiredByTime = Boolean(quote.validUntil && new Date(quote.validUntil).getTime() < Date.now());
  const isExpired = quote.status === 'EXPIRED' || isExpiredByTime;

  const subtotalVal = quote.subtotalTzs || quote.quotedPriceTzs || 0;
  const deliveryVal = quote.deliveryFeeTzs || 0;
  const totalVal = quote.totalTzs || quote.amountTzs || subtotalVal + deliveryVal;

  const formatExpiryTime = (isoString?: string) => {
    if (!isoString) return null;
    try {
      const d = new Date(isoString);
      return d.toLocaleTimeString('en-GB', {
        timeZone: 'Africa/Dar_es_Salaam',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      });
    } catch {
      return null;
    }
  };

  const expiryTime = formatExpiryTime(quote.validUntil);

  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: colors.surface,
          borderColor: isAccepted ? colors.primary : isExpired ? colors.error : colors.border,
        },
      ]}
    >
      {/* Header */}
      <View style={styles.header}>
        <View style={{ flex: 1 }}>
          <Text style={[styles.restaurantName, { color: colors.text }]}>
            {quote.restaurantName || (language === 'sw' ? 'Jiko Lililothibitishwa' : 'Verified Kitchen')}
          </Text>
          <Text style={[styles.revisionText, { color: colors.textSecondary }]}>
            {language === 'sw' ? 'Toleo la ofa' : 'Revision'} v{quote.revisionNumber || 1}
          </Text>
        </View>

        <Badge
          label={
            isAccepted
              ? language === 'sw' ? 'Imekubaliwa' : 'Accepted'
              : isExpired
              ? language === 'sw' ? 'Imekwisha Muda' : 'Expired'
              : isSuperseded
              ? language === 'sw' ? 'Imebadilishwa' : 'Superseded'
              : language === 'sw' ? 'Ofa Imepokelewa' : 'Offer Received'
          }
          variant={isAccepted ? 'success' : isExpired || isSuperseded ? 'neutral' : 'info'}
          size="sm"
        />
      </View>

      {/* Line Items */}
      {quote.items && quote.items.length > 0 && (
        <View style={[styles.lineItemsBox, { backgroundColor: `${colors.primary}08`, borderColor: colors.border }]}>
          <Text style={[styles.lineItemsHeader, { color: colors.text }]}>
            {language === 'sw' ? 'Mchanganuo wa Chakula:' : 'Quote Line Items:'}
          </Text>
          {quote.items.map((it: any, idx: number) => (
            <View key={idx} style={styles.lineItemRow}>
              <Text style={[styles.lineItemName, { color: colors.textSecondary }]}>{it.quantity}x {it.name}</Text>
              <Text style={[styles.lineItemPrice, { color: colors.text }]}>{formatTzs(it.lineTotalTzs || it.unitPriceTzs * it.quantity)}</Text>
            </View>
          ))}
        </View>
      )}

      {/* Financial Summary */}
      <View style={{ marginVertical: 2 }}>
        <Text style={[styles.subtotalText, { color: colors.textSecondary }]}>
          {language === 'sw' ? 'Chakula' : 'Subtotal'}: {formatTzs(subtotalVal)} | {language === 'sw' ? 'Usafiri' : 'Delivery'}: {formatTzs(deliveryVal)}
        </Text>
        <Text style={[styles.grandTotalText, { color: colors.text }]}>
          {language === 'sw' ? 'Jumla Kuu' : 'Grand Total'}: {formatTzs(totalVal)}
        </Text>
      </View>

      {/* Chef Notes */}
      {(quote.chefNotes || quote.restaurantNote) && (
        <Text style={[styles.notesText, { color: colors.textSecondary }]}>
          "{quote.chefNotes || quote.restaurantNote}"
        </Text>
      )}

      {/* Ready time and Expiry info */}
      <View style={styles.metaRow}>
        <View style={styles.metaItem}>
          <Ionicons name="time-outline" size={14} color={colors.textSecondary} />
          <Text style={[styles.metaText, { color: colors.textSecondary }]}>~{quote.estimatedPrepMinutes || 30} mins</Text>
        </View>
        {expiryTime && !isExpired && (
          <View style={styles.metaItem}>
            <Ionicons name="hourglass-outline" size={14} color={colors.textSecondary} />
            <Text style={[styles.metaText, { color: colors.textSecondary }]}>{language === 'sw' ? `Mwisho: ${expiryTime}` : `Valid until ${expiryTime}`}</Text>
          </View>
        )}
      </View>

      {/* Expiry Warning Notice if Expired */}
      {isExpired && !isAccepted && (
        <View style={[styles.expiredNotice, { backgroundColor: `${colors.error}12`, borderColor: colors.error }]}>
          <Ionicons name="alert-circle-outline" size={16} color={colors.error} />
          <Text style={[styles.expiredNoticeText, { color: colors.error }]}>
            {language === 'sw' ? 'Hii ofa imekwisha muda wake na haiwezi kukubaliwa.' : 'This quote has expired and can no longer be accepted.'}
          </Text>
        </View>
      )}

      {/* Action Footer */}
      <View style={styles.footer}>
        {isAccepted ? (
          <View style={[styles.wonPill, { backgroundColor: `${colors.success}18` }]}>
            <Text style={[styles.wonPillText, { color: colors.success }]}>
              {language === 'sw' ? '✓ Ofa Imelipwa & Imethibitishwa' : '✓ Quote Accepted & Confirmed'}
            </Text>
          </View>
        ) : isExpired || isSuperseded ? (
          <Button
            title={language === 'sw' ? 'Ofa Imekwisha' : 'Quote Expired'}
            variant="secondary"
            size="sm"
            disabled
            onPress={() => {}}
          />
        ) : (
          <Button
            title={isLocking ? (language === 'sw' ? 'Inafunga...' : 'Locking...') : (language === 'sw' ? 'Kubali Ofa & Lipa' : 'Accept Quote & Pay')}
            onPress={() => onAccept(quote)}
            variant="primary"
            size="sm"
            disabled={isLocking}
            loading={isLocking}
          />
        )}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: Radii.lg, padding: Spacing.md, marginBottom: Spacing.md, gap: Spacing.xs },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: Spacing.xs },
  restaurantName: { ...Typography.bodySemiBold, fontWeight: '700' },
  revisionText: { ...Typography.caption, marginTop: 2 },
  lineItemsBox: { borderWidth: 1, borderRadius: Radii.md, padding: Spacing.sm, marginVertical: 4, gap: 4 },
  lineItemsHeader: { ...Typography.caption, fontWeight: '700', marginBottom: 2 },
  lineItemRow: { flexDirection: 'row', justifyContent: 'space-between' },
  lineItemName: { ...Typography.caption },
  lineItemPrice: { ...Typography.caption, fontWeight: '600' },
  subtotalText: { ...Typography.bodySmall },
  grandTotalText: { ...Typography.bodySemiBold, fontWeight: '800', marginTop: 2 },
  notesText: { ...Typography.bodySmall, fontStyle: 'italic', marginVertical: 4 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, marginVertical: 4 },
  metaItem: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  metaText: { ...Typography.caption },
  expiredNotice: { flexDirection: 'row', alignItems: 'center', padding: Spacing.xs + 4, borderRadius: Radii.md, borderWidth: 1, gap: Spacing.xs, marginVertical: 4 },
  expiredNoticeText: { ...Typography.caption, fontWeight: '600', flex: 1 },
  footer: { marginTop: Spacing.xs, alignItems: 'flex-end' },
  wonPill: { paddingHorizontal: Spacing.md, paddingVertical: Spacing.xs + 2, borderRadius: Radii.full },
  wonPillText: { ...Typography.bodySmall, fontWeight: '700' },
});
