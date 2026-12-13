import { useThemedStyles } from '../../hooks/useThemedStyles';
import { formatDateOnly } from '../../utils/format';
import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  TextInput,
  Modal,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors } from '../../theme/colors';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Shadows } from '../../theme/shadows';
import { Typography } from '../../theme/typography';
import { formatTzs } from '../../utils/formatters';
import { CustomMealRequest } from '../../types/domain';
import { Button } from '../ui/Button';
import { EmptyState } from '../ui/EmptyState';
import { Badge } from '../ui/Badge';
import { useToast } from '../../context/ToastContext';
import { useLanguage } from '../../context/LanguageContext';

import { useTheme } from '../../context/ThemeContext';
import { ThemeColors, lightColors } from '../../theme/palettes';
import { createStyles } from './custom-meals/customMealStyles';
import { translate } from '../../i18n/translate';

export interface CustomMealQuotesPanelProps {
  requests: CustomMealRequest[];
  onSubmitQuote: (requestId: string, quote: { priceTzs: number; prepMinutes: number; deliveryFeeTzs?: number; message?: string }) => Promise<void>;
  onWithdrawQuote: (requestId: string) => Promise<void>;
  language?: 'en' | 'sw';
}

export const CustomMealQuotesPanel: React.FC<CustomMealQuotesPanelProps> = ({
  requests,
  onSubmitQuote,
  onWithdrawQuote,
  language = 'en',
}) => {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const { showToast } = useToast();
  const { t } = useLanguage();
  const [quotingRequest, setQuotingRequest] = useState<CustomMealRequest | null>(null);
  const [quotedPrice, setQuotedPrice] = useState('15000');
  const [quotedDeliveryFee, setQuotedDeliveryFee] = useState('3000');
  const [quotedPrepMins, setQuotedPrepMins] = useState('35');
  const [quotedMessage, setQuotedMessage] = useState(
    translate("restaurant.customMealQuotes.weCanPrepareThis", language)
  );
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleOpenQuote = (req: CustomMealRequest) => {
    setQuotingRequest(req);
    setQuotedPrice(String(req.budgetTzs || 15000));
    setQuotedDeliveryFee('3000');
  };

  const handleSendQuote = async () => {
    if (!quotingRequest) return;
    const priceNum = parseInt(quotedPrice.replace(/[^0-9]/g, ''), 10);
    const prepNum = parseInt(quotedPrepMins, 10) || 30;
    const isDelivery = quotingRequest.fulfillmentMode === 'RESTAURANT_DELIVERY';
    const deliveryFeeNum = isDelivery ? parseInt(quotedDeliveryFee.replace(/[^0-9]/g, ''), 10) || 0 : 0;

    if (isNaN(priceNum) || priceNum <= 0) {
      showToast({
        message: translate("restaurant.customMealQuotes.pleaseEnterAValid", language),
        type: 'warning',
      });
      return;
    }

    try {
      setIsSubmitting(true);
      await onSubmitQuote(quotingRequest.id, {
        priceTzs: priceNum,
        prepMinutes: prepNum,
        deliveryFeeTzs: deliveryFeeNum,
        message: quotedMessage.trim() || undefined,
      });
      setQuotingRequest(null);
      showToast({ message: t('portalQuoteSubmitted'), type: 'success' });
    } catch (err: any) {
      showToast({ message: err?.message || t('portalQuoteFailed'), type: 'error' });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <View style={styles.container}>
      <View style={styles.headerRow}>
        <View>
          <Text style={styles.title}>{t('portalCustomMeals')}</Text>
          <Text style={styles.sub}>
            {translate("restaurant.customMealQuotes.reviewCustomerDietaryRequests", language)}
          </Text>
        </View>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.listContainer}>
        {requests.length === 0 ? (
          <EmptyState
            title="No Active Custom Meal Requests"
            message="When diners in your neighborhood request bespoke or customized meals, inquiries will appear here."
            icon="restaurant-outline"
          />
        ) : (
          requests.map((req) => (
            <View key={req.id} style={styles.requestCard}>
              <View style={styles.cardHeader}>
                <View style={styles.dishTitleRow}>
                  <Text style={styles.dishName}>{req.dishName}</Text>
                  <View style={styles.servingsBadge}>
                    <Text style={styles.servingsText}>{req.servingsCount}</Text>
                  </View>
                </View>

                <Badge
                  label={req.status}
                  variant={(req.status as string) === 'QUOTE_SUBMITTED' ? 'info' : req.status === 'ACCEPTED' ? 'success' : 'neutral'}
                  size="sm"
                />
              </View>

              <View style={styles.detailsRow}>
                <Text style={styles.budgetLabel}>{translate("portal.ui.customerBudget")}</Text>
                <Text style={styles.budgetValue}>{formatTzs(req.budgetTzs)}</Text>
                <Text style={styles.optionLabel}>• {req.diningOption}</Text>
              </View>

              {req.specialInstructions ? (
                <View style={styles.instructionsBox}>
                  <Text style={styles.instructionsTitle}>{translate("portal.ui.instructionsPreferences")}</Text>
                  <Text style={styles.instructionsText}>{req.specialInstructions}</Text>
                </View>
              ) : null}

              {/* Action Buttons */}
              <View style={styles.cardFooter}>
                <Text style={styles.timeText}>
                  {formatDateOnly(req.createdAt, 'en')}
                </Text>

                <View style={styles.actionsGroup}>
                  {(req.status as string) === 'QUOTE_SUBMITTED' ? (
                    <Button
                      title="Withdraw Quote"
                      onPress={() => onWithdrawQuote(req.id)}
                      variant="outline"
                      size="sm"
                    />
                  ) : req.status === 'ACCEPTED' ? (
                    <View style={styles.acceptedPill}>
                      <Text style={styles.acceptedPillText}>{translate("portal.ui.quoteAcceptedByDiner")}{' '}</Text>
                    </View>
                  ) : (
                    <Button
                      title="Submit Chef Quote"
                      onPress={() => handleOpenQuote(req)}
                      variant="primary"
                      size="sm"
                    />
                  )}
                </View>
              </View>
            </View>
          ))
        )}
      </ScrollView>

      {/* Quote Formulation Modal */}
      <Modal visible={Boolean(quotingRequest)} transparent animationType="fade">
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>{translate("portal.ui.formulateChefQuote")}</Text>
              <TouchableOpacity accessibilityLabel="Action" onPress={() => setQuotingRequest(null)}>
                <Ionicons name="close" size={22} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <Text style={styles.modalSub}>{translate("portal.ui.dish")}{' '}<Text style={{ fontWeight: '700', color: colors.textPrimary }}>{quotingRequest?.dishName}</Text>
            </Text>

            <View style={styles.field}>
              <Text style={styles.fieldLabel}>{translate("portal.ui.quotedPriceTzs")}</Text>
              <TextInput
                style={styles.textInput}
                value={quotedPrice}
                onChangeText={setQuotedPrice}
                keyboardType="numeric"
              />
            </View>

            {quotingRequest?.fulfillmentMode === 'RESTAURANT_DELIVERY' && (
              <View style={styles.field}>
                <Text style={styles.fieldLabel}>{translate("portal.ui.merchantDeliveryFeeTzs")}</Text>
                <TextInput
                  style={styles.textInput}
                  value={quotedDeliveryFee}
                  onChangeText={setQuotedDeliveryFee}
                  keyboardType="numeric"
                  placeholder="e.g. 3000"
                />
              </View>
            )}

            <View style={styles.field}>
              <Text style={styles.fieldLabel}>{translate("portal.ui.estimatedPrepTimeMinutes")}</Text>
              <TextInput
                style={styles.textInput}
                value={quotedPrepMins}
                onChangeText={setQuotedPrepMins}
                keyboardType="numeric"
              />
            </View>

            <View style={styles.field}>
              <Text style={styles.fieldLabel}>{translate("portal.ui.chefNoteToCustomer")}</Text>
              <TextInput
                style={[styles.textInput, { minHeight: 60 }]}
                value={quotedMessage}
                onChangeText={setQuotedMessage}
                multiline
              />
            </View>

            <View style={styles.modalActionsRow}>
              <Button
                title="Cancel"
                onPress={() => setQuotingRequest(null)}
                variant="outline"
                style={{ flex: 1 }}
              />
              <Button
                title={isSubmitting ? 'Sending...' : 'Send Quote to Diner'}
                onPress={handleSendQuote}
                loading={isSubmitting}
                variant="primary"
                style={{ flex: 2 }}
              />
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
};
