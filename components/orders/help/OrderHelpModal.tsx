import { Colors } from '../../../theme/colors';
import React, { useState, useEffect } from 'react';
import {
  View, Text, Modal, ScrollView, TextInput,
  TouchableOpacity, StyleSheet, Platform, Linking, ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Spacing } from '../../../theme/spacing';
import { Radii } from '../../../theme/radius';
import { Typography } from '../../../theme/typography';
import { Shadows } from '../../../theme/shadows';
import { useTheme } from '../../../context/ThemeContext';
import { useLanguage } from '../../../context/LanguageContext';
import { Button } from '../../ui/Button';
import {
  OrderIssuesRepository, OrderIssue, OrderIssueType,
} from '../../../repositories/orderIssues.repository';
import { IssueTypeSelector } from './IssueTypeSelector';
import { ItemIssuePicker, OrderItemLine } from './ItemIssuePicker';
import { PhotoEvidencePicker } from './PhotoEvidencePicker';
import { OrderIssueTimeline } from './OrderIssueTimeline';
import { translate } from '../../../i18n/translate';

export interface OrderHelpModalProps {
  visible: boolean;
  onClose: () => void;
  order: {
    id: string;
    orderNumber?: string;
    restaurantName?: string;
    subtotalTzs?: number;
    totalTzs?: number;
    items?: OrderItemLine[];
    userId?: string;
  };
  userId: string;
}

const SUPPORT_WHATSAPP = process.env.EXPO_PUBLIC_SUPPORT_WHATSAPP || '+255700000000';
const SUPPORT_PHONE = process.env.EXPO_PUBLIC_SUPPORT_PHONE || '+255700000000';

export const OrderHelpModal: React.FC<OrderHelpModalProps> = ({
  visible,
  onClose,
  order,
  userId,
}) => {
  const { colors } = useTheme();
  const { language } = useLanguage();

  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [existingIssue, setExistingIssue] = useState<OrderIssue | null>(null);

  // Form state
  const [selectedType, setSelectedType] = useState<OrderIssueType | null>(null);
  const [selectedItems, setSelectedItems] = useState<Record<string, number>>({});
  const [photoPath, setPhotoPath] = useState<string | null>(null);
  const [description, setDescription] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (visible && order.id) {
      loadIssue();
    }
  }, [visible, order.id]);

  const loadIssue = async () => {
    setIsLoading(true);
    setErrorMessage(null);
    try {
      const issue = await OrderIssuesRepository.getIssueForOrder(order.id);
      setExistingIssue(issue);
    } catch {
      // ignore
    } finally {
      setIsLoading(false);
    }
  };

  const handleQuantityChange = (itemId: string, qty: number) => {
    setSelectedItems((prev) => {
      const copy = { ...prev };
      if (qty <= 0) {
        delete copy[itemId];
      } else {
        copy[itemId] = qty;
      }
      return copy;
    });
  };

  const handleSubmit = async () => {
    if (!selectedType) {
      setErrorMessage(
        translate("customer.orderHelp.pleaseSelectAnIssue", language)
      );
      return;
    }

    const isItemIssue = ['MISSING_ITEMS', 'WRONG_ITEMS', 'QUALITY'].includes(selectedType);
    const itemEntries = Object.entries(selectedItems).map(([id, qty]) => ({
      order_item_id: id,
      quantity: qty,
    }));

    if (isItemIssue && itemEntries.length === 0) {
      setErrorMessage(
        translate("customer.orderHelp.pleaseSelectAtLeast", language)
      );
      return;
    }

    setIsSubmitting(true);
    setErrorMessage(null);
    try {
      await OrderIssuesRepository.createIssue({
        orderId: order.id,
        issueType: selectedType,
        items: itemEntries,
        description: description.trim() || undefined,
        photoPath: photoPath || undefined,
      });

      await loadIssue();
    } catch (err: any) {
      setErrorMessage(err.message || 'Failed to submit issue');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleEscalate = async () => {
    if (!existingIssue) return;
    setIsSubmitting(true);
    try {
      await OrderIssuesRepository.requestReview(existingIssue.id);
      await loadIssue();
    } catch (err: any) {
      setErrorMessage(err.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const openWhatsApp = () => {
    const cleanPhone = SUPPORT_WHATSAPP.replace(/[^0-9]/g, '');
    const msg =
      translate("customer.orderHelp.helloMlohubINeed", language, { v0: order.orderNumber || order.id });
    const url = `https://wa.me/${cleanPhone}?text=${encodeURIComponent(msg)}`;
    Linking.openURL(url).catch(() => {});
  };

  const openPhone = () => {
    Linking.openURL(`tel:${SUPPORT_PHONE}`).catch(() => {});
  };

  if (!visible) return null;

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.overlay}>
        <View style={[styles.container, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          {/* Header */}
          <View style={styles.header}>
            <View>
              <Text style={[styles.headerTitle, { color: colors.text }]}>
                {translate("customer.orderHelp.orderHelpSupport", language)}
              </Text>
              <Text style={[styles.orderNumber, { color: colors.textSecondary }]}>
                #{order.orderNumber || order.id.slice(0, 8)} • {order.restaurantName || 'MloHub'}
              </Text>
            </View>
            <TouchableOpacity accessibilityLabel="Close" onPress={onClose} style={styles.closeBtn} activeOpacity={0.7}>
              <Ionicons name="close" size={24} color={colors.text} />
            </TouchableOpacity>
          </View>

          <ScrollView style={styles.body} contentContainerStyle={styles.bodyContent}>
            {isLoading ? (
              <ActivityIndicator size="large" color={colors.primary} style={{ marginTop: Spacing.xl }} />
            ) : existingIssue ? (
              <OrderIssueTimeline
                issue={existingIssue}
                onEscalate={handleEscalate}
                isEscalating={isSubmitting}
                language={language as 'en' | 'sw'}
              />
            ) : (
              <View>
                <IssueTypeSelector
                  selectedType={selectedType}
                  onSelect={(t) => {
                    setSelectedType(t);
                    setErrorMessage(null);
                  }}
                  language={language as 'en' | 'sw'}
                />

                {selectedType && ['MISSING_ITEMS', 'WRONG_ITEMS', 'QUALITY'].includes(selectedType) && order.items ? (
                  <ItemIssuePicker
                    orderItems={order.items}
                    selectedItems={selectedItems}
                    onQuantityChange={handleQuantityChange}
                    language={language as 'en' | 'sw'}
                  />
                ) : null}

                {selectedType ? (
                  <PhotoEvidencePicker
                    userId={userId}
                    photoPath={photoPath}
                    onPhotoUploaded={setPhotoPath}
                    language={language as 'en' | 'sw'}
                  />
                ) : null}

                {selectedType ? (
                  <View style={styles.noteSection}>
                    <Text style={[styles.inputLabel, { color: colors.text }]}>
                      {translate("customer.orderHelp.additionalDetailsOptional", language)}
                    </Text>
                    <TextInput
                      style={[
                        styles.textArea,
                        {
                          backgroundColor: colors.surface,
                          borderColor: colors.border,
                          color: colors.text,
                        },
                      ]}
                      value={description}
                      onChangeText={setDescription}
                      placeholder={
                        translate("customer.orderHelp.brieflyDescribeWhatHappened", language)
                      }
                      placeholderTextColor={colors.textSecondary}
                      multiline
                      numberOfLines={3}
                    />
                  </View>
                ) : null}

                {errorMessage ? (
                  <Text style={[styles.errorMsg, { color: colors.error }]}>{errorMessage}</Text>
                ) : null}

                {selectedType ? (
                  <Button
                    title={translate("customer.orderHelp.submitIssueReport", language)}
                    variant="primary"
                    onPress={handleSubmit}
                    loading={isSubmitting}
                    disabled={isSubmitting}
                    style={{ marginTop: Spacing.md }}
                  />
                ) : null}
              </View>
            )}

            {/* Talk to MloHub section */}
            <View style={[styles.supportBox, { backgroundColor: `${colors.primary}0D`, borderColor: colors.border }]}>
              <Text style={[styles.supportTitle, { color: colors.text }]}>
                {translate("customer.orderHelp.talkToMlohubSupport", language)}
              </Text>
              <Text style={[styles.supportSubtitle, { color: colors.textSecondary }]}>
                {translate("customer.orderHelp.weAreHereTo", language)}
              </Text>
              <View style={styles.contactRow}>
                <TouchableOpacity style={[styles.contactBtn, { backgroundColor: colors.success }]} onPress={openWhatsApp}>
                  <Ionicons name="logo-whatsapp" size={18} color={colors.white} />
                  <Text style={styles.contactBtnText}>{translate("common.ui.whatsapp")}</Text>
                </TouchableOpacity>
                <TouchableOpacity style={[styles.contactBtn, { backgroundColor: colors.primary }]} onPress={openPhone}>
                  <Ionicons name="call-outline" size={18} color={colors.white} />
                  <Text style={styles.contactBtnText}>
                    {translate("customer.orderHelp.callSupport", language)}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: Platform.OS === 'web' ? 'center' : 'flex-end',
    alignItems: 'center',
    padding: Platform.OS === 'web' ? Spacing.xl : 0,
  },
  container: {
    width: '100%',
    maxWidth: Platform.OS === 'web' ? 560 : undefined,
    height: Platform.OS === 'web' ? '85%' : '90%',
    borderTopLeftRadius: Radii.xl,
    borderTopRightRadius: Radii.xl,
    borderBottomLeftRadius: Platform.OS === 'web' ? Radii.xl : 0,
    borderBottomRightRadius: Platform.OS === 'web' ? Radii.xl : 0,
    borderWidth: Platform.OS === 'web' ? 1 : 0,
    overflow: 'hidden',
    ...Shadows.lg,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.xl,
    paddingVertical: Spacing.lg,
    borderBottomWidth: 1,
    borderBottomColor: Colors.borderLight,
  },
  headerTitle: {
    ...Typography.heading3,
    fontWeight: '700',
  },
  orderNumber: {
    ...Typography.bodySmall,
    marginTop: 2,
  },
  closeBtn: {
    padding: Spacing.xs,
  },
  body: {
    flex: 1,
  },
  bodyContent: {
    padding: Spacing.xl,
    paddingBottom: Spacing.xxl * 2,
  },
  noteSection: {
    marginTop: Spacing.sm,
  },
  inputLabel: {
    ...Typography.heading3,
    fontWeight: '700',
    marginBottom: Spacing.xs,
  },
  textArea: {
    borderWidth: 1,
    borderRadius: Radii.md,
    padding: Spacing.md,
    minHeight: 70,
    textAlignVertical: 'top',
  },
  errorMsg: {
    ...Typography.bodySmall,
    marginTop: Spacing.sm,
    fontWeight: '600',
  },
  supportBox: {
    marginTop: Spacing.xl,
    padding: Spacing.lg,
    borderRadius: Radii.lg,
    borderWidth: 1,
  },
  supportTitle: {
    ...Typography.heading3,
    fontWeight: '700',
  },
  supportSubtitle: {
    ...Typography.bodySmall,
    marginTop: 2,
    marginBottom: Spacing.md,
  },
  contactRow: {
    flexDirection: 'row',
    gap: Spacing.md,
  },
  contactBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: Spacing.md,
    borderRadius: Radii.md,
    gap: Spacing.xs,
  },
  contactBtnText: {
    ...Typography.label,
    color: Colors.white,
    fontWeight: '700',
  },
});
