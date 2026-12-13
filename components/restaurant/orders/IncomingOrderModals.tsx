import React from 'react';
import { View, Text, TouchableOpacity, Modal, TextInput } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Button } from '../../ui/Button';
import { Order } from '../../../types/domain';
import { ThemeColors } from '../../../theme/palettes';
import { translate, pickLocalized } from '../../../i18n/translate';

export interface IncomingOrderModalsProps {
  acceptingOrder: Order | null;
  setAcceptingOrder: (o: Order | null) => void;
  isCustomPrep: boolean;
  setIsCustomPrep: (v: boolean) => void;
  prepMinutes: number;
  setPrepMinutes: (v: number) => void;
  customPrepMinutesText: string;
  setCustomPrepMinutesText: (v: string) => void;
  isSubmittingAccept: boolean;
  handleConfirmAccept: () => void;
  rejectingOrder: Order | null;
  setRejectingOrder: (o: Order | null) => void;
  rejectReasonOptions: Array<{ value: string; labelEn: string; labelSw: string }>;
  rejectionReason: string;
  setRejectionReason: (v: string) => void;
  customReason: string;
  setCustomReason: (v: string) => void;
  isSubmittingReject: boolean;
  handleConfirmReject: () => void;
  language: 'en' | 'sw';
  colors: ThemeColors;
  styles: any;
}

export const IncomingOrderModals: React.FC<IncomingOrderModalsProps> = ({
  acceptingOrder, setAcceptingOrder, isCustomPrep, setIsCustomPrep,
  prepMinutes, setPrepMinutes, customPrepMinutesText, setCustomPrepMinutesText,
  isSubmittingAccept, handleConfirmAccept, rejectingOrder, setRejectingOrder,
  rejectReasonOptions, rejectionReason, setRejectionReason, customReason,
  setCustomReason, isSubmittingReject, handleConfirmReject, language, colors, styles,
}) => (
  <>
      {/* Accept Modal with Estimated Time */}
      <Modal visible={Boolean(acceptingOrder)} transparent animationType="fade">
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>{translate("portal.ui.acceptOrder", language)}{acceptingOrder?.orderNumber}</Text>
              <TouchableOpacity accessibilityLabel="Action" onPress={() => setAcceptingOrder(null)}>
                <Ionicons name="close" size={22} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <Text style={styles.modalPrompt}>
              {translate("portal.ui.setEstimatedPreparationTimeFor", language)}
            </Text>

            <View style={styles.prepOptionsRow}>
              {[15, 25, 35, 45].map((mins) => (
                <TouchableOpacity
                  key={mins}
                  style={[styles.prepPill, !isCustomPrep && prepMinutes === mins && styles.prepPillActive]}
                  onPress={() => {
                    setIsCustomPrep(false);
                    setPrepMinutes(mins);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={`${mins} mins`}
                >
                  <Text style={[styles.prepPillText, !isCustomPrep && prepMinutes === mins && styles.prepPillTextActive]}>
                    {mins}{translate("portal.ui.m")}</Text>
                </TouchableOpacity>
              ))}
              <TouchableOpacity
                style={[styles.prepPill, isCustomPrep && styles.prepPillActive]}
                onPress={() => setIsCustomPrep(true)}
                accessibilityRole="button"
                accessibilityLabel="Custom preparation time"
              >
                <Text style={[styles.prepPillText, isCustomPrep && styles.prepPillTextActive]}>
                  {translate("portal.ui.custom", language)}
                </Text>
              </TouchableOpacity>
            </View>

            {isCustomPrep && (
              <View style={styles.customPrepBox}>
                <Text style={styles.customPrepLabel}>
                  {translate("restaurant.incomingOrders.customPrepTime", language)}
                </Text>
                <TextInput
                  style={styles.customPrepInput}
                  value={customPrepMinutesText}
                  onChangeText={(val) => {
                    const cleaned = val.replace(/[^0-9]/g, '');
                    setCustomPrepMinutesText(cleaned);
                    const parsed = parseInt(cleaned, 10);
                    if (parsed && parsed > 0) {
                      setPrepMinutes(parsed);
                    }
                  }}
                  keyboardType="numeric"
                  placeholder="50"
                  placeholderTextColor={colors.textMuted}
                />
                <Text style={styles.customPrepUnit}>
                  {translate("restaurant.incomingOrders.mins", language)}
                </Text>
              </View>
            )}

            <View style={styles.modalActionsRow}>
              <Button
                title="Cancel"
                onPress={() => setAcceptingOrder(null)}
                variant="outline"
                style={{ flex: 1 }}
              />
              <Button
                title={isSubmittingAccept ? 'Accepting...' : 'Confirm & Notify Kitchen'}
                onPress={handleConfirmAccept}
                loading={isSubmittingAccept}
                variant="primary"
                style={{ flex: 2 }}
              />
            </View>
          </View>
        </View>
      </Modal>

      {/* Reject Modal with Mandatory Reason */}
      <Modal visible={Boolean(rejectingOrder)} transparent animationType="fade">
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: colors.danger }]}>
                {translate("portal.ui.rejectOrder", language)}{rejectingOrder?.orderNumber}
              </Text>
              <TouchableOpacity accessibilityLabel="Action" onPress={() => setRejectingOrder(null)}>
                <Ionicons name="close" size={22} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <Text style={styles.modalPrompt}>
              {translate("restaurant.incomingOrders.selectReasonForRejecting", language)}
            </Text>

            {rejectReasonOptions.map((opt) => (
              <TouchableOpacity
                key={opt.value}
                style={[styles.reasonOption, rejectionReason === opt.value && styles.reasonOptionSelected]}
                onPress={() => setRejectionReason(opt.value)}
              >
                <View style={[styles.radioDot, rejectionReason === opt.value && styles.radioDotActive]} />
                <Text style={styles.reasonText}>{pickLocalized(language, opt.labelEn, opt.labelSw)}</Text>
              </TouchableOpacity>
            ))}

            {rejectionReason === 'Other' && (
              <TextInput
                style={styles.customReasonInput}
                placeholder={translate("restaurant.incomingOrders.specifyRejectionReason", language)}
                value={customReason}
                onChangeText={setCustomReason}
              />
            )}

            <View style={styles.modalActionsRow}>
              <Button
                title={translate("restaurant.incomingOrders.keepOrder", language)}
                onPress={() => setRejectingOrder(null)}
                variant="outline"
                style={{ flex: 1 }}
              />
              <Button
                title={
                  isSubmittingReject
                    ? translate("restaurant.incomingOrders.rejecting", language)
                    : translate("restaurant.incomingOrders.confirmRejection", language)
                }
                onPress={handleConfirmReject}
                loading={isSubmittingReject}
                disabled={rejectionReason === 'Other' && !customReason.trim()}
                variant="danger"
                style={{ flex: 2 }}
              />
            </View>
          </View>
        </View>
      </Modal>
  </>
);
