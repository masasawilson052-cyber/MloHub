import React from 'react';
import { View, Text, Modal, TouchableOpacity, StyleSheet, TextInput } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Notification } from '../../context/NotificationContext';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { Spacing, Radii, Shadows } from '../../constants/theme';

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
                {language === 'sw' ? 'Stakabadhi ya Malipo' : 'Payment Receipt'}
              </Text>
              <TouchableOpacity onPress={onCloseReceipt}>
                <Ionicons name="close" size={24} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <View style={modalStyles.receiptContent}>
              <View style={modalStyles.receiptRow}>
                <Text style={{ color: colors.textMuted }}>{language === 'sw' ? 'Namba ya Oda' : 'Order #'}</Text>
                <Text style={[modalStyles.boldText, { color: colors.text }]}>
                  {receiptNotif?.data?.orderNumber || receiptNotif?.data?.orderId || '--'}
                </Text>
              </View>
              <View style={modalStyles.receiptRow}>
                <Text style={{ color: colors.textMuted }}>{language === 'sw' ? 'Kiasi Kilicholipwa' : 'Amount Paid'}</Text>
                <Text style={[modalStyles.boldText, { color: colors.primary }]}>
                  TZS {Number(receiptNotif?.data?.amount || 0).toLocaleString()}
                </Text>
              </View>
              <View style={modalStyles.receiptRow}>
                <Text style={{ color: colors.textMuted }}>{language === 'sw' ? 'Njia ya Malipo' : 'Payment Method'}</Text>
                <Text style={[modalStyles.boldText, { color: colors.text }]}>
                  {receiptNotif?.data?.paymentMethod || 'Mobile Money'}
                </Text>
              </View>
            </View>

            <TouchableOpacity
              style={[modalStyles.primaryBtn, { backgroundColor: colors.primary }]}
              onPress={onCloseReceipt}
            >
              <Text style={modalStyles.primaryBtnText}>{language === 'sw' ? 'Sawa' : 'Done'}</Text>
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
                {language === 'sw' ? 'Taarifa za Meza' : 'Reservation Details'}
              </Text>
              <TouchableOpacity onPress={onCloseReservation}>
                <Ionicons name="close" size={24} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <View style={modalStyles.receiptContent}>
              <View style={modalStyles.receiptRow}>
                <Text style={{ color: colors.textMuted }}>{language === 'sw' ? 'Mkahawa' : 'Restaurant'}</Text>
                <Text style={[modalStyles.boldText, { color: colors.text }]}>
                  {reservationNotif?.data?.restaurantName || 'MloHub Partner'}
                </Text>
              </View>
              <View style={modalStyles.receiptRow}>
                <Text style={{ color: colors.textMuted }}>{language === 'sw' ? 'Tarehe & Saa' : 'Date & Time'}</Text>
                <Text style={[modalStyles.boldText, { color: colors.text }]}>
                  {reservationNotif?.data?.reservationTime || '--:--'}
                </Text>
              </View>
              <View style={modalStyles.receiptRow}>
                <Text style={{ color: colors.textMuted }}>{language === 'sw' ? 'Watu' : 'Guests'}</Text>
                <Text style={[modalStyles.boldText, { color: colors.text }]}>
                  {reservationNotif?.data?.partySize || 2} {language === 'sw' ? 'watu' : 'guests'}
                </Text>
              </View>
            </View>

            <TouchableOpacity
              style={[modalStyles.primaryBtn, { backgroundColor: colors.primary }]}
              onPress={onCloseReservation}
            >
              <Text style={modalStyles.primaryBtnText}>{language === 'sw' ? 'Funga' : 'Close'}</Text>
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
                {language === 'sw' ? 'Tathmini Huduma' : 'Rate Your Experience'}
              </Text>
              <TouchableOpacity onPress={onCloseRating}>
                <Ionicons name="close" size={24} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <View style={modalStyles.starsRow}>
              {[1, 2, 3, 4, 5].map((star) => (
                <TouchableOpacity key={star} onPress={() => setStars(star)}>
                  <Ionicons
                    name={star <= stars ? 'star' : 'star-outline'}
                    size={32}
                    color={star <= stars ? '#FFB800' : colors.textMuted}
                  />
                </TouchableOpacity>
              ))}
            </View>

            <TextInput
              style={[
                modalStyles.commentInput,
                { color: colors.text, borderColor: colors.borderLight, backgroundColor: colors.surfaceInteractive },
              ]}
              placeholder={language === 'sw' ? 'Toa maoni yako (hiari)...' : 'Leave your feedback (optional)...'}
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
              <Text style={modalStyles.primaryBtnText}>{language === 'sw' ? 'Wasilisha' : 'Submit Review'}</Text>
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
    fontSize: 18,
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
    fontSize: 14,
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
    fontSize: 14,
    textAlignVertical: 'top',
    marginBottom: Spacing.lg,
  },
  primaryBtn: {
    paddingVertical: 12,
    borderRadius: Radii.lg,
    alignItems: 'center',
  },
  primaryBtnText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
});
