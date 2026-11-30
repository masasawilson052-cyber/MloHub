import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Spacing } from '../../../theme/spacing';
import { Radii } from '../../../theme/radius';
import { Typography } from '../../../theme/typography';
import { useTheme } from '../../../context/ThemeContext';
import { Button } from '../../ui/Button';
import { formatTzs } from '../../../utils/formatters';
import { OrderIssue } from '../../../repositories/orderIssues.repository';

export interface OrderIssueTimelineProps {
  issue: OrderIssue;
  onEscalate?: () => Promise<void>;
  isEscalating?: boolean;
  language: 'en' | 'sw';
}

export const OrderIssueTimeline: React.FC<OrderIssueTimelineProps> = ({
  issue,
  onEscalate,
  isEscalating = false,
  language,
}) => {
  const { colors } = useTheme();

  const getStatusDisplay = () => {
    switch (issue.status) {
      case 'OPEN':
        return {
          title: language === 'sw' ? 'Ombi Linakaguliwa' : 'Issue Under Review',
          subtitle:
            language === 'sw'
              ? 'Mkahawa au timu ya MloHub inalipitia sasa.'
              : 'The restaurant or MloHub team is reviewing your report.',
          badgeColor: colors.warning,
          icon: 'time-outline' as keyof typeof Ionicons.glyphMap,
        };
      case 'RESOLVED':
        return {
          title: language === 'sw' ? 'Tatizo Limetatuliwa' : 'Issue Resolved',
          subtitle:
            language === 'sw'
              ? 'Marejesho ya fedha yamethibitishwa na yanashughulikiwa.'
              : 'A refund has been approved and is being processed.',
          badgeColor: colors.success,
          icon: 'checkmark-circle-outline' as keyof typeof Ionicons.glyphMap,
        };
      case 'DECLINED':
        return {
          title: language === 'sw' ? 'Ombi Limekataliwa' : 'Issue Declined',
          subtitle:
            language === 'sw'
              ? 'Mkahawa haujakubali ombi hili. Unaweza kuomba ukaguzi wa MloHub.'
              : 'The restaurant declined this request. You can request a MloHub admin review.',
          badgeColor: colors.error,
          icon: 'close-circle-outline' as keyof typeof Ionicons.glyphMap,
        };
      case 'ESCALATED':
        return {
          title: language === 'sw' ? 'Inakaguliwa na Wasimamizi' : 'MloHub Admin Review',
          subtitle:
            language === 'sw'
              ? 'Timu maalum ya MloHub inachunguza kesi hii.'
              : 'A senior MloHub specialist is investigating your case.',
          badgeColor: colors.info,
          icon: 'shield-checkmark-outline' as keyof typeof Ionicons.glyphMap,
        };
      default:
        return {
          title: issue.status,
          subtitle: '',
          badgeColor: colors.primary,
          icon: 'alert-circle-outline' as keyof typeof Ionicons.glyphMap,
        };
    }
  };

  const statusInfo = getStatusDisplay();

  return (
    <View style={styles.container}>
      {/* Status banner */}
      <View
        style={[
          styles.statusCard,
          {
            backgroundColor: `${statusInfo.badgeColor}15`,
            borderColor: statusInfo.badgeColor,
          },
        ]}
      >
        <Ionicons name={statusInfo.icon} size={24} color={statusInfo.badgeColor} />
        <View style={styles.statusContent}>
          <Text style={[styles.statusTitle, { color: statusInfo.badgeColor }]}>
            {statusInfo.title}
          </Text>
          <Text style={[styles.statusSubtitle, { color: colors.textSecondary }]}>
            {statusInfo.subtitle}
          </Text>
        </View>
      </View>

      {/* Claim details */}
      <View style={[styles.detailBox, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <Text style={[styles.detailHeading, { color: colors.text }]}>
          {language === 'sw' ? 'Maelezo ya Tatizo:' : 'Report Details:'}
        </Text>
        <Text style={[styles.detailRow, { color: colors.textSecondary }]}>
          {language === 'sw' ? 'Aina:' : 'Type:'}{' '}
          <Text style={{ color: colors.text, fontWeight: '600' }}>{issue.issue_type}</Text>
        </Text>

        {issue.items && issue.items.length > 0 ? (
          <View style={styles.itemsList}>
            {issue.items.map((it, idx) => (
              <Text key={idx} style={[styles.itemLine, { color: colors.text }]}>
                • {it.item_name || 'Item'} x {it.quantity} (
                {formatTzs(it.line_total_tzs || (it.unit_price_tzs || 0) * it.quantity)})
              </Text>
            ))}
          </View>
        ) : null}

        {issue.claim_amount_tzs > 0 ? (
          <Text style={[styles.claimAmount, { color: colors.primary }]}>
            {language === 'sw' ? 'Thamani ya dai:' : 'Claim total:'}{' '}
            {formatTzs(issue.claim_amount_tzs)}
          </Text>
        ) : null}

        {issue.description ? (
          <Text style={[styles.noteText, { color: colors.textSecondary }]}>
            "{issue.description}"
          </Text>
        ) : null}
      </View>

      {/* Restaurant response */}
      {issue.restaurant_response_action ? (
        <View style={[styles.responseBox, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <Text style={[styles.responseHeading, { color: colors.text }]}>
            {language === 'sw' ? 'Majibu ya Mkahawa:' : 'Restaurant Response:'}
          </Text>
          <Text style={[styles.responseAction, { color: colors.text }]}>
            {issue.restaurant_response_action === 'REFUND_FULL'
              ? language === 'sw'
                ? 'Marejesho Kamili ya Chakula'
                : 'Full Food Refund'
              : issue.restaurant_response_action === 'REFUND_ITEMS'
              ? language === 'sw'
                ? 'Marejesho ya Vitu Vilivyoathirika'
                : 'Items Refund'
              : language === 'sw'
              ? 'Ombi limekataliwa'
              : 'Declined'}
          </Text>
          {issue.restaurant_note ? (
            <Text style={[styles.responseNote, { color: colors.textSecondary }]}>
              "{issue.restaurant_note}"
            </Text>
          ) : null}
        </View>
      ) : null}

      {/* Admin resolution */}
      {issue.admin_resolution_action ? (
        <View style={[styles.responseBox, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <Text style={[styles.responseHeading, { color: colors.text }]}>
            {language === 'sw' ? 'Uamuzi wa Wasimamizi wa MloHub:' : 'MloHub Admin Resolution:'}
          </Text>
          <Text style={[styles.responseAction, { color: colors.text }]}>
            {issue.admin_resolution_action} ({issue.admin_resolution_responsibility})
          </Text>
          {issue.admin_note ? (
            <Text style={[styles.responseNote, { color: colors.textSecondary }]}>
              "{issue.admin_note}"
            </Text>
          ) : null}
        </View>
      ) : null}

      {/* Escalation button if declined */}
      {issue.status === 'DECLINED' && onEscalate ? (
        <View style={styles.escalateWrap}>
          <Text style={[styles.escalatePrompt, { color: colors.textSecondary }]}>
            {language === 'sw'
              ? 'Hujaridhika na jibu la mkahawa? Tuma ombi kwa timu yetu ya usuluhishi.'
              : 'Not satisfied with the restaurant response? Escalate to MloHub admin review.'}
          </Text>
          <Button
            title={language === 'sw' ? 'Omba Ukaguzi wa MloHub' : 'Request MloHub Review'}
            variant="primary"
            onPress={onEscalate}
            loading={isEscalating}
            disabled={isEscalating}
          />
        </View>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    paddingVertical: Spacing.sm,
  },
  statusCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: Spacing.md,
    borderRadius: Radii.lg,
    borderWidth: 1.5,
    marginBottom: Spacing.md,
  },
  statusContent: {
    flex: 1,
    marginLeft: Spacing.md,
  },
  statusTitle: {
    ...Typography.heading3,
    fontWeight: '700',
  },
  statusSubtitle: {
    ...Typography.bodySmall,
    marginTop: 2,
  },
  detailBox: {
    padding: Spacing.md,
    borderRadius: Radii.lg,
    borderWidth: 1,
    marginBottom: Spacing.md,
  },
  detailHeading: {
    ...Typography.heading3,
    fontWeight: '700',
    marginBottom: Spacing.xs,
  },
  detailRow: {
    ...Typography.bodyMedium,
    marginBottom: Spacing.xs,
  },
  itemsList: {
    marginVertical: Spacing.xs,
    paddingLeft: Spacing.sm,
  },
  itemLine: {
    ...Typography.bodyMedium,
    marginBottom: 2,
  },
  claimAmount: {
    ...Typography.heading3,
    fontWeight: '700',
    marginTop: Spacing.xs,
  },
  noteText: {
    ...Typography.bodySmall,
    fontStyle: 'italic',
    marginTop: Spacing.xs,
  },
  responseBox: {
    padding: Spacing.md,
    borderRadius: Radii.lg,
    borderWidth: 1,
    marginBottom: Spacing.md,
  },
  responseHeading: {
    ...Typography.heading3,
    fontWeight: '700',
    marginBottom: Spacing.xs,
  },
  responseAction: {
    ...Typography.bodyMedium,
    fontWeight: '600',
  },
  responseNote: {
    ...Typography.bodySmall,
    fontStyle: 'italic',
    marginTop: Spacing.xs,
  },
  escalateWrap: {
    marginTop: Spacing.sm,
  },
  escalatePrompt: {
    ...Typography.bodySmall,
    marginBottom: Spacing.md,
    textAlign: 'center',
  },
});
