import { Colors } from '../../theme/colors';
import React, { useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  Image,
  StyleSheet,
  ActivityIndicator,
  Linking,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Typography } from '../../theme/typography';
import { useTheme } from '../../context/ThemeContext';
import { Button } from '../ui/Button';
import { formatTzs } from '../../utils/formatters';
import { OrderIssue, OrderIssuesRepository } from '../../repositories/orderIssues.repository';
import { translate } from '../../i18n/translate';

export interface OrderIssueResponseCardProps {
  issue: OrderIssue;
  onResponded?: () => Promise<void>;
  language?: 'en' | 'sw';
}

export const OrderIssueResponseCard: React.FC<OrderIssueResponseCardProps> = ({
  issue,
  onResponded,
  language = 'sw',
}) => {
  const { colors } = useTheme();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [declineMode, setDeclineMode] = useState(false);
  const [declineNote, setDeclineNote] = useState('');
  const [photoSignedUrl, setPhotoSignedUrl] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const isItemIssue = ['MISSING_ITEMS', 'WRONG_ITEMS', 'QUALITY'].includes(issue.issue_type);

  const handleViewPhoto = async () => {
    if (!issue.photo_path) return;
    try {
      const url = await OrderIssuesRepository.getPhotoSignedUrl(issue.photo_path);
      if (url) {
        setPhotoSignedUrl(url);
        Linking.openURL(url).catch(() => {});
      }
    } catch {
      // ignore
    }
  };

  const handleAction = async (action: 'REFUND_ITEMS' | 'REFUND_FULL' | 'DECLINE') => {
    if (action === 'DECLINE' && !declineNote.trim()) {
      setErrorMessage(
        translate("restaurant.orderIssueResponse.pleaseEnterAReason", language)
      );
      return;
    }

    setIsSubmitting(true);
    setErrorMessage(null);
    try {
      await OrderIssuesRepository.respondIssue({
        issueId: issue.id,
        action,
        note: action === 'DECLINE' ? declineNote.trim() : undefined,
      });

      setDeclineMode(false);
      if (onResponded) await onResponded();
    } catch (err: any) {
      setErrorMessage(err.message || 'Action failed');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <View style={[styles.card, { backgroundColor: `${colors.error}0A`, borderColor: colors.error }]}>
      <View style={styles.header}>
        <View style={styles.titleRow}>
          <Ionicons name="warning-outline" size={20} color={colors.error} />
          <Text style={[styles.title, { color: colors.error }]}>
            {translate("restaurant.orderIssueResponse.customerReportedAProblem", language)}
          </Text>
        </View>
        <Text style={[styles.statusBadge, { color: colors.textSecondary }]}>
          {issue.status}
        </Text>
      </View>

      <Text style={[styles.issueType, { color: colors.text }]}>
        {translate("restaurant.orderIssueResponse.issue", language)} {issue.issue_type}
      </Text>

      {/* Reported items */}
      {issue.items && issue.items.length > 0 ? (
        <View style={styles.itemsBox}>
          {issue.items.map((it, idx) => (
            <Text key={idx} style={[styles.itemText, { color: colors.text }]}>
              • {it.item_name || 'Item'}{' '}{translate("ui.lit.k349")}{' '}{it.quantity} (
              {formatTzs(it.line_total_tzs || (it.unit_price_tzs || 0) * it.quantity)})
            </Text>
          ))}
        </View>
      ) : null}

      {issue.claim_amount_tzs > 0 ? (
        <Text style={[styles.claimTotal, { color: colors.primary }]}>
          {translate("restaurant.orderIssueResponse.claimTotal", language)}{' '}
          {formatTzs(issue.claim_amount_tzs)}
        </Text>
      ) : null}

      {issue.description ? (
        <Text style={[styles.descText, { color: colors.textSecondary }]}>
          "{issue.description}"
        </Text>
      ) : null}

      {/* Photo evidence */}
      {issue.photo_path ? (
        <TouchableOpacity style={styles.photoBtn} onPress={handleViewPhoto} activeOpacity={0.7}>
          <Ionicons name="image-outline" size={16} color={colors.primary} />
          <Text style={[styles.photoBtnText, { color: colors.primary }]}>
            {translate("restaurant.orderIssueResponse.viewEvidencePhoto", language)}
          </Text>
        </TouchableOpacity>
      ) : null}

      {/* Action buttons if OPEN */}
      {issue.status === 'OPEN' ? (
        !isItemIssue ? (
          <View style={[styles.adminNotice, { backgroundColor: `${colors.info}15` }]}>
            <Ionicons name="information-circle-outline" size={18} color={colors.info} />
            <Text style={[styles.adminNoticeText, { color: colors.info }]}>
              {translate("restaurant.orderIssueResponse.thisIssueIsRouted", language)}
            </Text>
          </View>
        ) : declineMode ? (
          <View style={styles.declineSection}>
            <TextInput
              style={[
                styles.declineInput,
                { backgroundColor: colors.surface, borderColor: colors.border, color: colors.text },
              ]}
              value={declineNote}
              onChangeText={setDeclineNote}
              placeholder={
                translate("restaurant.orderIssueResponse.reasonForDecliningReviewed", language)
              }
              placeholderTextColor={colors.textSecondary}
              multiline
            />
            <View style={styles.actionRow}>
              <Button
                title={translate("restaurant.branchManager.cancel", language)}
                variant="outline"
                onPress={() => setDeclineMode(false)}
                disabled={isSubmitting}
                style={{ flex: 1 }}
              />
              <Button
                title={translate("restaurant.orderIssueResponse.confirmDecline", language)}
                variant="danger"
                onPress={() => handleAction('DECLINE')}
                loading={isSubmitting}
                disabled={isSubmitting}
                style={{ flex: 1 }}
              />
            </View>
          </View>
        ) : (
          <View style={styles.actionRow}>
            {issue.claim_amount_tzs > 0 ? (
              <Button
                title={
                  translate("restaurant.orderIssueResponse.refundItems", language, { v0: formatTzs(issue.claim_amount_tzs) })
                }
                variant="outline"
                onPress={() => handleAction('REFUND_ITEMS')}
                loading={isSubmitting}
                disabled={isSubmitting}
                style={{ flex: 1 }}
              />
            ) : null}
            <Button
              title={translate("restaurant.orderIssueResponse.refundAll", language)}
              variant="outline"
              onPress={() => handleAction('REFUND_FULL')}
              loading={isSubmitting}
              disabled={isSubmitting}
              style={{ flex: 1 }}
            />
            <Button
              title={translate("restaurant.orderIssueResponse.decline", language)}
              variant="danger"
              onPress={() => setDeclineMode(true)}
              disabled={isSubmitting}
              style={{ flex: 1 }}
            />
          </View>
        )
      ) : (
        <View style={styles.resolvedInfo}>
          <Text style={[styles.resolvedText, { color: colors.text }]}>
            {issue.status}: {issue.restaurant_response_action || issue.admin_resolution_action}
          </Text>
          {issue.restaurant_note || issue.admin_note ? (
            <Text style={[styles.noteText, { color: colors.textSecondary }]}>
              "{issue.restaurant_note || issue.admin_note}"
            </Text>
          ) : null}
        </View>
      )}

      {errorMessage ? (
        <Text style={[styles.errorText, { color: colors.error }]}>{errorMessage}</Text>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    padding: Spacing.md,
    borderRadius: Radii.lg,
    borderWidth: 1.5,
    marginVertical: Spacing.sm,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: Spacing.xs,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
  title: {
    ...Typography.heading3,
    fontWeight: '700',
  },
  statusBadge: {
    ...Typography.labelSmall,
    fontWeight: '700',
    textTransform: 'uppercase',
  },
  issueType: {
    ...Typography.bodyMedium,
    fontWeight: '600',
    marginTop: 2,
  },
  itemsBox: {
    marginVertical: Spacing.xs,
    paddingLeft: Spacing.sm,
  },
  itemText: {
    ...Typography.bodySmall,
  },
  claimTotal: {
    ...Typography.heading3,
    fontWeight: '700',
    marginVertical: Spacing.xs,
  },
  descText: {
    ...Typography.bodySmall,
    fontStyle: 'italic',
    marginBottom: Spacing.xs,
  },
  photoBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    marginVertical: Spacing.xs,
  },
  photoBtnText: {
    ...Typography.label,
    fontWeight: '600',
  },
  adminNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: Spacing.sm,
    borderRadius: Radii.md,
    gap: Spacing.xs,
    marginTop: Spacing.xs,
  },
  adminNoticeText: {
    ...Typography.bodySmall,
    flex: 1,
  },
  actionRow: {
    flexDirection: 'row',
    gap: Spacing.sm,
    marginTop: Spacing.sm,
  },
  declineSection: {
    marginTop: Spacing.sm,
  },
  declineInput: {
    borderWidth: 1,
    borderRadius: Radii.md,
    padding: Spacing.sm,
    minHeight: 60,
    marginBottom: Spacing.sm,
  },
  resolvedInfo: {
    marginTop: Spacing.sm,
    paddingTop: Spacing.xs,
    borderTopWidth: 1,
    borderTopColor: Colors.borderLight,
  },
  resolvedText: {
    ...Typography.bodyMedium,
    fontWeight: '600',
  },
  noteText: {
    ...Typography.bodySmall,
    fontStyle: 'italic',
  },
  errorText: {
    ...Typography.bodySmall,
    marginTop: Spacing.xs,
  },
});
