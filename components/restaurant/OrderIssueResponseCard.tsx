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
        language === 'sw'
          ? 'Tafadhali andika sababu ya kukataa ombi.'
          : 'Please enter a reason for declining.'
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
            {language === 'sw' ? 'Mteja ameripoti tatizo' : 'Customer reported a problem'}
          </Text>
        </View>
        <Text style={[styles.statusBadge, { color: colors.textSecondary }]}>
          {issue.status}
        </Text>
      </View>

      <Text style={[styles.issueType, { color: colors.text }]}>
        {language === 'sw' ? 'Tatizo:' : 'Issue:'} {issue.issue_type}
      </Text>

      {/* Reported items */}
      {issue.items && issue.items.length > 0 ? (
        <View style={styles.itemsBox}>
          {issue.items.map((it, idx) => (
            <Text key={idx} style={[styles.itemText, { color: colors.text }]}>
              • {it.item_name || 'Item'} x {it.quantity} (
              {formatTzs(it.line_total_tzs || (it.unit_price_tzs || 0) * it.quantity)})
            </Text>
          ))}
        </View>
      ) : null}

      {issue.claim_amount_tzs > 0 ? (
        <Text style={[styles.claimTotal, { color: colors.primary }]}>
          {language === 'sw' ? 'Kiasi kinachoombwa:' : 'Claim total:'}{' '}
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
            {language === 'sw' ? 'Angalia picha ya ushahidi' : 'View evidence photo'}
          </Text>
        </TouchableOpacity>
      ) : null}

      {/* Action buttons if OPEN */}
      {issue.status === 'OPEN' ? (
        !isItemIssue ? (
          <View style={[styles.adminNotice, { backgroundColor: `${colors.info}15` }]}>
            <Ionicons name="information-circle-outline" size={18} color={colors.info} />
            <Text style={[styles.adminNoticeText, { color: colors.info }]}>
              {language === 'sw'
                ? 'Tatizo hili linashughulikiwa na usaidizi wa MloHub (Admin queue).'
                : 'This issue is routed to MloHub customer support (Admin queue).'}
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
                language === 'sw'
                  ? 'Sababu ya kukataa (itakaguliwa na MloHub)...'
                  : 'Reason for declining (reviewed by MloHub)...'
              }
              placeholderTextColor={colors.textSecondary}
              multiline
            />
            <View style={styles.actionRow}>
              <Button
                title={language === 'sw' ? 'Ghairi' : 'Cancel'}
                variant="outline"
                onPress={() => setDeclineMode(false)}
                disabled={isSubmitting}
                style={{ flex: 1 }}
              />
              <Button
                title={language === 'sw' ? 'Thibitisha Kukataa' : 'Confirm Decline'}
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
                  language === 'sw'
                    ? `Rudisha Vitu (${formatTzs(issue.claim_amount_tzs)})`
                    : `Refund Items (${formatTzs(issue.claim_amount_tzs)})`
                }
                variant="outline"
                onPress={() => handleAction('REFUND_ITEMS')}
                loading={isSubmitting}
                disabled={isSubmitting}
                style={{ flex: 1 }}
              />
            ) : null}
            <Button
              title={language === 'sw' ? 'Rudisha Yote' : 'Refund All'}
              variant="outline"
              onPress={() => handleAction('REFUND_FULL')}
              loading={isSubmitting}
              disabled={isSubmitting}
              style={{ flex: 1 }}
            />
            <Button
              title={language === 'sw' ? 'Kataa' : 'Decline'}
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
    borderTopColor: '#EEEEEE',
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
