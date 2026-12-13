import { Ionicons } from '@expo/vector-icons';
import { useThemedStyles } from '../../hooks/useThemedStyles';
import { Typography } from '../../theme/typography';
/**
 * Stage 11: Trust Explanation Modal
 * Transparently explains why a dish price or restaurant listing is trusted or unverified.
 * Gives plain-language reasons without exposing raw calculation math.
 */

import React from 'react';
import {
  Modal,
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  Platform,
} from 'react-native';
import { Colors, Spacing, Radii, Shadows } from '../../constants/theme';
import { DishTrustAssessment, RestaurantTrustAssessment } from '../../types/trust';
import { useLanguage } from '../../context/LanguageContext';

import { useTheme } from '../../context/ThemeContext';
import { ThemeColors, lightColors } from '../../theme/palettes';

import { translate } from '../../i18n/translate';
interface TrustExplanationModalProps {
  visible: boolean;
  onClose: () => void;
  dishAssessment?: DishTrustAssessment | null;
  restaurantAssessment?: RestaurantTrustAssessment | null;
  onOpenReportModal?: () => void;
}

export const TrustExplanationModal: React.FC<TrustExplanationModalProps> = ({
  visible,
  onClose,
  dishAssessment,
  restaurantAssessment,
  onOpenReportModal,
}) => {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const { getTrustBadgeLabel, getTrustBadgeExplanation } = useLanguage();
  if (!visible) return null;

  const dishBadgeLabel = dishAssessment
    ? getTrustBadgeLabel(dishAssessment.badgeCode || dishAssessment.badgeLabel)
    : '';
  const dishBadgeExplanation = dishAssessment
    ? getTrustBadgeExplanation(dishAssessment.badgeCode || dishAssessment.badgeLabel) || dishAssessment.shortExplanation
    : '';

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <View style={styles.backdrop}>
        <View style={styles.sheetContainer}>
          {/* Header */}
          <View style={styles.header}>
            <View style={styles.headerTitleRow}>
              <Text style={styles.shieldIcon}></Text>
              <Text style={styles.headerTitle}>{translate("common.ui.whyYouCanTrustThis")}</Text>
            </View>
            <TouchableOpacity
              onPress={onClose}
              hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
              accessibilityRole="button"
              accessibilityLabel="Close trust explanation"
            >
              <Ionicons name="close" size={20} color={colors.textPrimary} />
            </TouchableOpacity>
          </View>

          <ScrollView style={styles.body} contentContainerStyle={styles.bodyContent}>
            {/* Dish Trust Section */}
            {dishAssessment ? (
              <View style={styles.sectionCard}>
                <Text style={styles.sectionCategory}>{translate("common.ui.dishPriceFreshness")}</Text>
                <View style={styles.badgeRow}>
                  <View
                    style={[
                      styles.tierPill,
                      dishAssessment.badgeTone === 'positive' && styles.tierPillPositive,
                      dishAssessment.badgeTone === 'warning' && styles.tierPillWarning,
                      dishAssessment.badgeTone === 'critical' && styles.tierPillCritical,
                      dishAssessment.badgeTone === 'neutral' && styles.tierPillNeutral,
                    ]}
                  >
                    <Text
                      style={[
                        styles.tierPillText,
                        dishAssessment.badgeTone === 'positive' && styles.tierTextPositive,
                        dishAssessment.badgeTone === 'warning' && styles.tierTextWarning,
                        dishAssessment.badgeTone === 'critical' && styles.tierTextCritical,
                        dishAssessment.badgeTone === 'neutral' && styles.tierTextNeutral,
                      ]}
                    >
                      {dishBadgeLabel}
                    </Text>
                  </View>
                  <Text style={styles.dishNameTitle}>{dishAssessment.dishName}</Text>
                </View>

                <Text style={styles.explanationText}>
                  {dishBadgeExplanation}
                </Text>

                {dishAssessment.detailedReasons.length > 0 ? (
                  <View style={styles.reasonsList}>
                    {dishAssessment.detailedReasons.map((reason, idx) => (
                      <View key={idx} style={styles.reasonItem}>
                        <Text style={styles.bulletDot}>•</Text>
                        <Text style={styles.reasonText}>{reason}</Text>
                      </View>
                    ))}
                  </View>
                ) : null}
              </View>
            ) : null}

            {/* Restaurant Trust Section */}
            {restaurantAssessment ? (
              <View style={styles.sectionCard}>
                <Text style={styles.sectionCategory}>{translate("common.ui.restaurantReliability")}</Text>
                <View style={styles.badgeRow}>
                  <View
                    style={[
                      styles.tierPill,
                      restaurantAssessment.badgeTone === 'positive' && styles.tierPillPositive,
                      restaurantAssessment.badgeTone === 'warning' && styles.tierPillWarning,
                      restaurantAssessment.badgeTone === 'neutral' && styles.tierPillNeutral,
                    ]}
                  >
                    <Text
                      style={[
                        styles.tierPillText,
                        restaurantAssessment.badgeTone === 'positive' && styles.tierTextPositive,
                        restaurantAssessment.badgeTone === 'warning' && styles.tierTextWarning,
                        restaurantAssessment.badgeTone === 'neutral' && styles.tierTextNeutral,
                      ]}
                    >
                      {restaurantAssessment.summaryBadge}
                    </Text>
                  </View>
                  <Text style={styles.dishNameTitle}>
                    {restaurantAssessment.restaurantName}
                  </Text>
                </View>

                {/* Identity & Legal */}
                <View style={styles.dimensionRow}>
                  <Text style={styles.dimensionLabel}>{translate("common.ui.legalRegistration")}</Text>
                  <Text style={styles.dimensionValue}>
                    {restaurantAssessment.explanations.identity}
                  </Text>
                </View>

                {/* Order Fulfillment */}
                <View style={styles.dimensionRow}>
                  <Text style={styles.dimensionLabel}>{translate("common.ui.fulfillmentRecord")}</Text>
                  <Text style={styles.dimensionValue}>
                    {restaurantAssessment.explanations.fulfillment}
                  </Text>
                </View>

                {/* Report Health */}
                <View style={styles.dimensionRow}>
                  <Text style={styles.dimensionLabel}>{translate("common.ui.priceComplaints")}</Text>
                  <Text style={styles.dimensionValue}>
                    {restaurantAssessment.explanations.reportHealth}
                  </Text>
                </View>
              </View>
            ) : null}

            {/* Transparency Guarantee Banner */}
            <View style={styles.guaranteeBox}>
              <Text style={styles.guaranteeTitle}>{' '}{translate("common.ui.ourVerificationStandards")}</Text>
              <Text style={styles.guaranteeBody}>{translate("common.ui.pricesOnMlohubAreAudited")}</Text>
            </View>

            {/* Action Buttons */}
            {onOpenReportModal ? (
              <TouchableOpacity
                style={styles.reportBtn}
                onPress={() => {
                  onClose();
                  onOpenReportModal();
                }}
                accessibilityRole="button"
                accessibilityLabel="Report a price or menu discrepancy"
              >
                <Text style={styles.reportBtnText}>{' '}{translate("common.ui.reportPriceOrMenuError")}</Text>
              </TouchableOpacity>
            ) : null}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
};

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: Spacing.md,
  },
  sheetContainer: {
    width: '100%',
    maxWidth: 480,
    maxHeight: '85%',
    backgroundColor: colors.card,
    borderRadius: Radii.lg,
    overflow: 'hidden',
    ...Platform.select({
      ios: Shadows.modal,
      android: { elevation: 8 },
      default: {},
    }),
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.divider,
  },
  headerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  shieldIcon: {
    fontSize: Typography.heading.fontSize,
  },
  headerTitle: {
    fontSize: Typography.heading.fontSize,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  closeBtn: {
    fontSize: Typography.heading.fontSize,
    color: colors.textSecondary,
    fontWeight: '600',
    padding: Spacing.xs,
  },
  body: {
    flex: 1,
  },
  bodyContent: {
    padding: Spacing.lg,
    gap: Spacing.md,
  },
  sectionCard: {
    backgroundColor: colors.appBackground,
    borderRadius: Radii.md,
    padding: Spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  sectionCategory: {
    fontSize: Typography.caption.fontSize,
    fontWeight: '800',
    color: colors.textSecondary,
    letterSpacing: 0.8,
    marginBottom: Spacing.sm,
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    marginBottom: Spacing.sm,
    flexWrap: 'wrap',
  },
  tierPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    backgroundColor: colors.divider,
  },
  tierPillPositive: {
    backgroundColor: colors.successSoft,
  },
  tierPillWarning: {
    backgroundColor: colors.warningSoft,
  },
  tierPillCritical: {
    backgroundColor: colors.dangerSoft,
  },
  tierPillNeutral: {
    backgroundColor: colors.surfaceInteractive,
  },
  tierPillText: {
    fontSize: Typography.caption.fontSize,
    fontWeight: '700',
  },
  tierTextPositive: {
    color: colors.success,
  },
  tierTextWarning: {
    color: colors.warning,
  },
  tierTextCritical: {
    color: colors.danger,
  },
  tierTextNeutral: {
    color: colors.textSecondary,
  },
  dishNameTitle: {
    fontSize: Typography.body.fontSize,
    fontWeight: '700',
    color: colors.textPrimary,
    flexShrink: 1,
  },
  explanationText: {
    fontSize: Typography.bodySmall.fontSize,
    color: colors.textSecondary,
    lineHeight: 20,
    marginBottom: Spacing.sm,
  },
  reasonsList: {
    marginTop: Spacing.xs,
    gap: 4,
  },
  reasonItem: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
  },
  bulletDot: {
    fontSize: Typography.bodySmall.fontSize,
    color: colors.textSecondary,
    lineHeight: 18,
  },
  reasonText: {
    fontSize: Typography.bodySmall.fontSize,
    color: colors.textSecondary,
    lineHeight: 18,
    flex: 1,
  },
  dimensionRow: {
    marginTop: Spacing.sm,
    gap: 2,
  },
  dimensionLabel: {
    fontSize: Typography.caption.fontSize,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  dimensionValue: {
    fontSize: Typography.bodySmall.fontSize,
    color: colors.textPrimary,
  },
  guaranteeBox: {
    backgroundColor: colors.infoSoft,
    borderRadius: Radii.md,
    padding: Spacing.md,
    borderWidth: 1,
    borderColor: colors.info,
  },
  guaranteeTitle: {
    fontSize: Typography.bodySmall.fontSize,
    fontWeight: '700',
    color: colors.info,
    marginBottom: 4,
  },
  guaranteeBody: {
    fontSize: Typography.caption.fontSize,
    color: colors.info,
    lineHeight: 18,
  },
  reportBtn: {
    backgroundColor: colors.card,
    borderWidth: 1.5,
    borderColor: colors.primary,
    borderRadius: Radii.md,
    paddingVertical: Spacing.md,
    alignItems: 'center',
    marginTop: Spacing.xs,
  },
  reportBtnText: {
    color: colors.primary,
    fontWeight: '700',
    fontSize: Typography.bodySmall.fontSize,
  },
});
