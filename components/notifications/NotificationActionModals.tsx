import { Typography } from '../../theme/typography';
import { Colors } from '../../theme/colors';
import React from 'react';
import { View, Text, Modal, TouchableOpacity, StyleSheet, TextInput } from 'react-native';
import { Notification } from '../../context/NotificationContext';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { Spacing, Radii, Shadows } from '../../constants/theme';
import { translate } from '../../i18n/translate';
import { formatMoney } from '../../utils/format';
import { Icon, resolveIconName } from '../ui/Icon';

export interface ActionModalsProps {
  receiptNotif: Notification | null;
  onCloseReceipt: () => void;
  reservationNotif: Notification | null;
  onCloseReservation: () => void;
  ratingNotif: Notification | null;
  onCloseRating: () => void;
  onSubmitRating: (rating: number, comment: string) => void;
}

export const NotificationActionModals: React.FC<ActionModalsProps> = ({
  receiptNotif,
  onCloseReceipt,
  reservationNotif,
  onCloseReservation,
  ratingNotif,
  onCloseRating,
  onSubmitRating,
}) => {
  const { language } = useLanguage();
  const { colors } = useTheme();
  const [stars, setStars] = React.useState(5);
  const [comment, setComment] = React.useState('');

  return (
    <>
      {/* 1. RECEIPT MODAL */}
      <Modal visible={!!receiptNotif} transparent animationType="fade" onRequestClose={onCloseReceipt}>
        <View style={modalStyles.overlay}>
          <View style={[modalStyles.dialog, { backgroundColor: colors.surface }]}>
            <View style={modalStyles.dialogHeader}>
              <Text style={[modalStyles.dialogTitle, { color: colors.text }]}>
                {translate("notifications.notificationActionModa.paymentReceipt", language)}
              </Text>
              <TouchableOpacity accessibilityLabel="Close" onPress={onCloseReceipt}>
                <Icon name="close" size={24} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <View style={modalStyles.receiptContent}>
              <View style={modalStyles.receiptRow}>
                <Text style={{ color: colors.textMuted }}>{translate("notifications.notificationActionModa.order", language)}</Text>
                <Text style={[modalStyles.boldText, { color: colors.text }]}>
                  {receiptNotif?.data?.orderNumber || receiptNotif?.data?.orderId || '--'}
                </Text>
              </View>
              <View style={modalStyles.receiptRow}>
                <Text style={{ color: colors.textMuted }}>{translate("notifications.notificationActionModa.amountPaid", language)}</Text>
                <Text style={[modalStyles.boldText, { color: colors.primary }]}>{formatMoney(Number(receiptNotif?.data?.amount || 0))}
                </Text>
              </View>
              <View style={modalStyles.receiptRow}>
                <Text style={{ color: colors.textMuted }}>{translate("notifications.notificationActionModa.paymentMethod", language)}</Text>
                <Text style={[modalStyles.boldText, { color: colors.text }]}>
                  {receiptNotif?.data?.paymentMethod || 'Mobile Money'}
                </Text>
              </View>
            </View>

            <TouchableOpacity
              style={[modalStyles.primaryBtn, { backgroundColor: colors.primary }]}
              onPress={onCloseReceipt}
            >
              <Text style={modalStyles.primaryBtnText}>{translate("notifications.notificationActionModa.done", language)}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* 2. RESERVATION MODAL */}
      <Modal visible={!!reservationNotif} transparent animationType="fade" onRequestClose={onCloseReservation}>
        <View style={modalStyles.overlay}>
          <View style={[modalStyles.dialog, { backgroundColor: colors.surface }]}>
            <View style={modalStyles.dialogHeader}>
              <Text style={[modalStyles.dialogTitle, { color: colors.text }]}>
                {translate("notifications.notificationActionModa.reservationDetails", language)}
              </Text>
              <TouchableOpacity accessibilityLabel="Close" onPress={onCloseReservation}>
                <Icon name="close" size={24} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <View style={modalStyles.receiptContent}>
              <View style={modalStyles.receiptRow}>
                <Text style={{ color: colors.textMuted }}>{translate("notifications.notificationActionModa.restaurant", language)}</Text>
                <Text style={[modalStyles.boldText, { color: colors.text }]}>
                  {reservationNotif?.data?.restaurantName || 'MloHub Partner'}
                </Text>
              </View>
              <View style={modalStyles.receiptRow}>
                <Text style={{ color: colors.textMuted }}>{translate("notifications.notificationActionModa.dateTime", language)}</Text>
                <Text style={[modalStyles.boldText, { color: colors.text }]}>
                  {reservationNotif?.data?.reservationTime || '--:--'}
                </Text>
              </View>
              <View style={modalStyles.receiptRow}>
                <Text style={{ color: colors.textMuted }}>{translate("notifications.notificationActionModa.guests", language)}</Text>
                <Text style={[modalStyles.boldText, { color: colors.text }]}>
                  {reservationNotif?.data?.partySize || 2} {translate("notifications.notificationActionModa.guests2", language)}
                </Text>
              </View>
            </View>

            <TouchableOpacity
              style={[modalStyles.primaryBtn, { backgroundColor: colors.primary }]}
              onPress={onCloseReservation}
            >
              <Text style={modalStyles.primaryBtnText}>{translate("notifications.notificationActionModa.close", language)}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* 3. RATING MODAL */}
      <Modal visible={!!ratingNotif} transparent animationType="fade" onRequestClose={onCloseRating}>
        <View style={modalStyles.overlay}>
          <View style={[modalStyles.dialog, { backgroundColor: colors.surface }]}>
            <View style={modalStyles.dialogHeader}>
              <Text style={[modalStyles.dialogTitle, { color: colors.text }]}>
                {translate("notifications.notificationActionModa.rateYourExperience", language)}
              </Text>
              <TouchableOpacity accessibilityLabel="Close" onPress={onCloseRating}>
                <Icon name="close" size={24} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <View style={modalStyles.starsRow}>
              {[1, 2, 3, 4, 5].map((star) => (
                <TouchableOpacity accessibilityLabel="Action" key={star} onPress={() => setStars(star)}>
                  <Icon
                    name={resolveIconName(String(star <= stars ? 'star' : 'star-outline'))}
                    size={32}
                    color={star <= stars ? colors.border : colors.textMuted}
                  />
                </TouchableOpacity>
              ))}
            </View>

            <TextInput
              style={[
                modalStyles.commentInput,
                { color: colors.text, borderColor: colors.borderLight, backgroundColor: colors.surfaceInteractive },
              ]}
              placeholder={translate("notifications.notificationActionModa.leaveYourFeedbackOptional", language)}
              placeholderTextColor={colors.textMuted}
              multiline
              numberOfLines={3}
              value={comment}
              onChangeText={setComment}
            />

            <TouchableOpacity
              style={[modalStyles.primaryBtn, { backgroundColor: colors.primary }]}
              onPress={() => {
                onSubmitRating(stars, comment);
                setComment('');
              }}
            >
              <Text style={modalStyles.primaryBtnText}>{translate("notifications.notificationActionModa.submitReview", language)}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </>
  );
};

const modalStyles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: Spacing.lg,
  },
  dialog: {
    width: '100%',
    maxWidth: 420,
    borderRadius: Radii.xl,
    padding: Spacing.lg,
    ...Shadows.md,
  },
  dialogHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: Spacing.md,
  },
  dialogTitle: {
    fontSize: Typography.heading.fontSize,
    fontWeight: '700',
  },
  receiptContent: {
    gap: Spacing.sm,
    marginVertical: Spacing.md,
  },
  receiptRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 4,
  },
  boldText: {
    fontSize: Typography.bodySmall.fontSize,
    fontWeight: '700',
  },
  starsRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: Spacing.sm,
    marginVertical: Spacing.md,
  },
  commentInput: {
    borderWidth: 1,
    borderRadius: Radii.md,
    padding: Spacing.md,
    fontSize: Typography.bodySmall.fontSize,
    textAlignVertical: 'top',
    marginBottom: Spacing.lg,
  },
  primaryBtn: {
    paddingVertical: 12,
    borderRadius: Radii.lg,
    alignItems: 'center',
  },
  primaryBtnText: {
    color: Colors.white,
    fontSize: Typography.body.fontSize,
    fontWeight: '700',
  },
});
