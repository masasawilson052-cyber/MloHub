import { useThemedStyles } from '../../hooks/useThemedStyles';
import { Typography } from '../../theme/typography';
/**
 * Stage 11: Customer Discrepancy Reporting Modal
 * Enables customers to report wrong prices, out-of-stock items, or inaccurate hours.
 * Includes client-side rate limit messaging and anti-sabotage safeguards.
 */

import React, { useState } from 'react';
import {
  Modal,
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  ScrollView,
  Platform,
  ActivityIndicator,
} from 'react-native';
import { Colors, Spacing, Radii, Shadows } from '../../constants/theme';
import { ReportCategory } from '../../types/trust';
import { DataReportsRepository } from '../../repositories/dataReports.repository';
import { useAuth } from '../../context/AuthContext';

import { useTheme } from '../../context/ThemeContext';
import { ThemeColors, lightColors } from '../../theme/palettes';

import { translate } from '../../i18n/translate';
import { formatMoney } from '../../utils/format';
import { Icon, resolveIconName } from '../ui/Icon';
interface ReportDiscrepancyModalProps {
  visible: boolean;
  onClose: () => void;
  restaurantId: string;
  restaurantName: string;
  branchId?: string;
  dishId?: string;
  dishName: string;
  listedPrice?: number;
  userId?: string;
  onSuccess?: () => void;
}

export const ReportDiscrepancyModal: React.FC<ReportDiscrepancyModalProps> = ({
  visible,
  onClose,
  restaurantId,
  restaurantName,
  branchId,
  dishId,
  dishName,
  listedPrice,
  userId,
  onSuccess,
}) => {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const { user } = useAuth();
  const [category, setCategory] = useState<ReportCategory>('PRICE_DISCREPANCY');
  const [reportedPrice, setReportedPrice] = useState<string>('');
  const [description, setDescription] = useState<string>('');
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<{ isError: boolean; message: string } | null>(null);

  if (!visible) return null;

  const categories: { key: ReportCategory; label: string; icon: string }[] = [
    { key: 'PRICE_DISCREPANCY', label: 'Price is Wrong', icon: 'cash-outline' },
    { key: 'OUT_OF_STOCK', label: 'Item Sold Out', icon: 'close-circle-outline' },
    { key: 'DISH_NOT_ON_MENU', label: 'Not on Menu', icon: 'list-outline' },
    { key: 'CLOSED_DURING_OPEN_HOURS', label: 'Branch Closed', icon: 'lock-closed-outline' },
    { key: 'OTHER', label: 'Other Issue', icon: 'chatbubble-outline' },
  ];

  const handleSubmit = async () => {
    setFeedback(null);
    setSubmitting(true);

    const numericPrice = reportedPrice ? parseFloat(reportedPrice.replace(/[^0-9.]/g, '')) : undefined;

    // Map ReportCategory to DataReportType understood by DataReportsRepository
    const reportTypeMap: Record<ReportCategory, string> = {
      PRICE_DISCREPANCY: 'WRONG_PRICE',
      OUT_OF_STOCK: 'ITEM_UNAVAILABLE',
      DISH_NOT_ON_MENU: 'ITEM_UNAVAILABLE',
      CLOSED_DURING_OPEN_HOURS: 'WRONG_HOURS',
      WRONG_LOCATION: 'WRONG_LOCATION',
      OTHER: 'OTHER',
    };

    try {
      const authenticatedUserId = user?.id || userId;
      if (!authenticatedUserId) {
        throw new Error('Sign in before submitting a discrepancy report.');
      }
      await DataReportsRepository.submit({
        reporterUserId: authenticatedUserId,
        reporterName: undefined,
        restaurantId,
        restaurantName,
        branchId,
        menuItemId: dishId,
        menuItemName: dishName,
        reportType: reportTypeMap[category] as any,
        message: description.trim() || `Customer reported: ${category.replace(/_/g, ' ').toLowerCase()}`,
        reportedValue: numericPrice != null ? `${formatMoney(numericPrice)}` : category,
        catalogValue: listedPrice != null ? `${formatMoney(listedPrice)}` : undefined,
        status: 'OPEN',
      });

      setFeedback({
        isError: false,
        message: 'Thank you! Your report has been submitted for kitchen and admin verification.',
      });

      setTimeout(() => {
        setSubmitting(false);
        if (onSuccess) onSuccess();
        onClose();
      }, 1400);
    } catch (err: any) {
      setFeedback({
        isError: true,
        message: err.message || 'An unexpected error occurred.',
      });
      setSubmitting(false);
    }
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <View style={styles.backdrop}>
        <View style={styles.container}>
          {/* Header */}
          <View style={styles.header}>
            <View>
              <Text style={styles.headerTitle}>{translate("common.ui.reportDiscrepancy")}</Text>
              <Text style={styles.subTitle}>
                {dishName} • {restaurantName}
              </Text>
            </View>
            <TouchableOpacity accessibilityLabel="Close" onPress={onClose} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
              <Icon name="close" size={20} color={colors.textPrimary} />
            </TouchableOpacity>
          </View>

          <ScrollView style={styles.body} contentContainerStyle={styles.bodyContent}>
            {/* Feedback Alert */}
            {feedback ? (
              <View
                style={[
                  styles.feedbackBox,
                  feedback.isError ? styles.feedbackBoxError : styles.feedbackBoxSuccess,
                ]}
              >
                <Text
                  style={[
                    styles.feedbackText,
                    feedback.isError ? styles.feedbackTextError : styles.feedbackTextSuccess,
                  ]}
                >
                  {feedback.isError ? ' ' : ' '}
                  {feedback.message}
                </Text>
              </View>
            ) : null}

            {/* Category Selector */}
            <Text style={styles.fieldLabel}>{translate("common.ui.whatIsTheIssue")}</Text>
            <View style={styles.categoryGrid}>
              {categories.map((c) => {
                const isSelected = category === c.key;
                return (
                  <TouchableOpacity
                    key={c.key}
                    style={[styles.categoryCard, isSelected && styles.categoryCardSelected]}
                    onPress={() => setCategory(c.key)}
                  >
                    <Icon name={resolveIconName(String(c.icon as any))} size={18} color={colors.primary} />
                    <Text
                      style={[
                        styles.categoryLabel,
                        isSelected && styles.categoryLabelSelected,
                      ]}
                    >
                      {c.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {/* Price inputs if category is PRICE_DISCREPANCY */}
            {category === 'PRICE_DISCREPANCY' ? (
              <View style={styles.priceRow}>
                <View style={styles.priceCol}>
                  <Text style={styles.fieldLabel}>{translate("common.ui.listedPrice")}</Text>
                  <Text style={styles.listedPriceDisplay}>
                    {listedPrice != null ? `${formatMoney(listedPrice)}` : 'N/A'}
                  </Text>
                </View>
                <View style={styles.priceCol}>
                  <Text style={styles.fieldLabel}>{translate("common.ui.actualPriceSeen")}</Text>
                  <TextInput
                    style={styles.priceInput}
                    placeholder="e.g. 15000"
                    placeholderTextColor={colors.inputPlaceholder}
                    keyboardType="numeric"
                    value={reportedPrice}
                    onChangeText={setReportedPrice}
                  />
                </View>
              </View>
            ) : null}

            {/* Details input */}
            <Text style={styles.fieldLabel}>{translate("common.ui.additionalDetailsOptional")}</Text>
            <TextInput
              style={styles.textArea}
              placeholder="e.g. Waiter mentioned price changed last week..."
              placeholderTextColor={colors.inputPlaceholder}
              multiline
              numberOfLines={3}
              value={description}
              onChangeText={setDescription}
            />

            {/* Anti-sabotage disclaimer */}
            <Text style={styles.disclaimerText}>{translate("common.ui.toProtectPartnerKitchensDiscrepancy")}</Text>

            {/* Submit Button */}
            <TouchableOpacity
              style={[styles.submitBtn, submitting && styles.submitBtnDisabled]}
              onPress={handleSubmit}
              disabled={submitting}
              accessibilityRole="button"
              accessibilityLabel="Submit discrepancy report"
            >
              {submitting ? (
                <ActivityIndicator color={colors.onPrimary} size="small" />
              ) : (
                <Text style={styles.submitBtnText}>{translate("common.ui.submitReportForVerification")}</Text>
              )}
            </TouchableOpacity>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
};

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.6)',
    justifyContent: 'flex-end',
  },
  container: {
    backgroundColor: colors.card,
    borderTopLeftRadius: Radii.lg,
    borderTopRightRadius: Radii.lg,
    maxHeight: '90%',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: Spacing.lg,
    borderBottomWidth: 1,
    borderBottomColor: colors.divider,
  },
  headerTitle: {
    fontSize: Typography.heading.fontSize,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  subTitle: {
    fontSize: Typography.bodySmall.fontSize,
    color: colors.textSecondary,
    marginTop: 2,
  },
  closeBtn: {
    fontSize: Typography.heading.fontSize,
    color: colors.textSecondary,
    fontWeight: '600',
  },
  body: {
    maxHeight: 520,
  },
  bodyContent: {
    padding: Spacing.lg,
    gap: Spacing.md,
  },
  feedbackBox: {
    padding: Spacing.md,
    borderRadius: Radii.md,
  },
  feedbackBoxError: {
    backgroundColor: colors.dangerSoft,
    borderWidth: 1,
    borderColor: colors.danger,
  },
  feedbackBoxSuccess: {
    backgroundColor: colors.successSoft,
    borderWidth: 1,
    borderColor: colors.success,
  },
  feedbackText: {
    fontSize: Typography.bodySmall.fontSize,
    lineHeight: 18,
  },
  feedbackTextError: {
    color: colors.danger,
    fontWeight: '600',
  },
  feedbackTextSuccess: {
    color: colors.success,
    fontWeight: '600',
  },
  fieldLabel: {
    fontSize: Typography.bodySmall.fontSize,
    fontWeight: '700',
    color: colors.textSecondary,
    marginBottom: 4,
  },
  categoryGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  categoryCard: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.appBackground,
    gap: 6,
  },
  categoryCardSelected: {
    borderColor: colors.primary,
    backgroundColor: colors.primarySoft,
  },
  categoryIcon: {
    fontSize: Typography.body.fontSize,
  },
  categoryLabel: {
    fontSize: Typography.bodySmall.fontSize,
    color: colors.textSecondary,
    fontWeight: '600',
  },
  categoryLabelSelected: {
    color: colors.primary,
  },
  priceRow: {
    flexDirection: 'row',
    gap: Spacing.md,
  },
  priceCol: {
    flex: 1,
  },
  listedPriceDisplay: {
    fontSize: Typography.body.fontSize,
    fontWeight: '700',
    color: colors.textSecondary,
    paddingVertical: 10,
  },
  priceInput: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: Radii.md,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: Typography.bodySmall.fontSize,
    color: colors.textPrimary,
    backgroundColor: colors.card,
  },
  textArea: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: Radii.md,
    padding: 12,
    fontSize: Typography.bodySmall.fontSize,
    color: colors.textPrimary,
    textAlignVertical: 'top',
    height: 70,
  },
  disclaimerText: {
    fontSize: Typography.caption.fontSize,
    color: colors.textSecondary,
    lineHeight: 16,
  },
  submitBtn: {
    backgroundColor: colors.primary,
    paddingVertical: Spacing.md,
    borderRadius: Radii.md,
    alignItems: 'center',
    marginTop: Spacing.sm,
  },
  submitBtnDisabled: {
    opacity: 0.6,
  },
  submitBtnText: {
    color: colors.onPrimary,
    fontWeight: '700',
    fontSize: Typography.body.fontSize,
  },
});
