import { Typography } from '../../../theme/typography';
import React, { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, Modal, TextInput, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ConfirmSheet } from '../../ui/ConfirmSheet';
import { MerchantPayoutDestination, PayoutDestinationType } from '../../../types/domain';
import { ThemeColors } from '../../../theme/palettes';
import { useAuth } from '../../../context/AuthContext';
import { supabase } from '../../../lib/supabase';
import { EarningsPayoutStyles } from './earningsModalStyles';
import { translate } from '../../../i18n/translate';

interface Props {
  styles: EarningsPayoutStyles;
  colors: ThemeColors;
  language: 'en' | 'sw';
  t: (key: any) => string;
  isAddDestModalVisible: boolean;
  onCloseAddModal: () => void;
  destType: PayoutDestinationType;
  onChangeDestType: (type: PayoutDestinationType) => void;
  provider: string;
  onChangeProvider: (val: string) => void;
  rawAccountIdentifier: string;
  onChangeRawAccountIdentifier: (val: string) => void;
  accountName: string;
  onChangeAccountName: (val: string) => void;
  isDefaultDest: boolean;
  onToggleDefaultDest: () => void;
  isSavingDest: boolean;
  onSaveDestination: () => void;
  replacingDest: MerchantPayoutDestination | null;
  onCancelReplace: () => void;
  onConfirmReplace: () => void;
  pendingDisableDestId: string | null;
  onCancelDisable: () => void;
  onConfirmDisable: (destId: string) => void;
}

export const EarningsModals: React.FC<Props> = ({
  styles,
  colors,
  language,
  t,
  isAddDestModalVisible,
  onCloseAddModal,
  destType,
  onChangeDestType,
  provider,
  onChangeProvider,
  rawAccountIdentifier,
  onChangeRawAccountIdentifier,
  accountName,
  onChangeAccountName,
  isDefaultDest,
  onToggleDefaultDest,
  isSavingDest,
  onSaveDestination,
  replacingDest,
  onCancelReplace,
  onConfirmReplace,
  pendingDisableDestId,
  onCancelDisable,
  onConfirmDisable,
}) => {
  const { user } = useAuth();
  const ownerPhone = user?.phone || '';
  const [otpCode, setOtpCode] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [otpVerified, setOtpVerified] = useState(false);
  const [otpBusy, setOtpBusy] = useState(false);
  const [otpErr, setOtpErr] = useState<string | null>(null);

  useEffect(() => {
    if (isAddDestModalVisible) {
      setOtpCode('');
      setOtpSent(false);
      setOtpVerified(false);
      setOtpErr(null);
    }
  }, [isAddDestModalVisible]);

  const handleSendOtp = async () => {
    if (!ownerPhone) {
      setOtpErr(translate("restaurant.earningsModals.ownerPhoneNumberNot", language));
      return;
    }
    setOtpBusy(true);
    setOtpErr(null);
    try {
      const { data, error } = await supabase.functions.invoke('send-otp', {
        body: { phone: ownerPhone, purpose: 'PAYOUT_DESTINATION_CHANGE', language },
      });
      if (error || data?.success === false) throw new Error(data?.message || error?.message || 'OTP send failed.');
      setOtpSent(true);
    } catch (e: any) {
      setOtpErr(e?.message || 'Failed to send OTP.');
    } finally {
      setOtpBusy(false);
    }
  };

  const handleVerifyOtp = async () => {
    setOtpBusy(true);
    setOtpErr(null);
    try {
      const { data, error } = await supabase.functions.invoke('verify-otp', {
        body: { phone: ownerPhone, otp: otpCode.trim(), purpose: 'PAYOUT_DESTINATION_CHANGE' },
      });
      if (error || data?.success !== true) throw new Error(data?.message || error?.message || 'Invalid OTP.');
      setOtpVerified(true);
    } catch (e: any) {
      setOtpErr(e?.message || 'OTP verification failed.');
    } finally {
      setOtpBusy(false);
    }
  };

  return (
  <>
    {isAddDestModalVisible && (
      <Modal visible={true} transparent={true} animationType="fade" onRequestClose={onCloseAddModal}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                {translate("restaurant.earningsModals.addPayoutDestination", language)}
              </Text>
              <TouchableOpacity accessibilityLabel="Action" onPress={onCloseAddModal}>
                <Ionicons name="close" size={24} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <Text style={styles.modalSub}>
              {translate("restaurant.earningsModals.newPayoutNumbersHave", language)}
            </Text>

            <View style={styles.typeSelectorRow}>
              <TouchableOpacity
                style={[styles.typeBtn, destType === 'MOBILE_MONEY' && styles.typeBtnActive]}
                onPress={() => {
                  onChangeDestType('MOBILE_MONEY');
                  onChangeProvider('M-Pesa');
                }}
              >
                <Text style={[styles.typeBtnText, destType === 'MOBILE_MONEY' && styles.typeBtnTextActive]}>
                  Mobile Money
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.typeBtn, destType === 'BANK_ACCOUNT' && styles.typeBtnActive]}
                onPress={() => {
                  onChangeDestType('BANK_ACCOUNT');
                  onChangeProvider('CRDB Bank');
                }}
              >
                <Text style={[styles.typeBtnText, destType === 'BANK_ACCOUNT' && styles.typeBtnTextActive]}>
                  Bank Account
                </Text>
              </TouchableOpacity>
            </View>

            <Text style={styles.inputLabel}>{destType === 'MOBILE_MONEY' ? 'Operator' : 'Bank Name'}</Text>
            <TextInput
              style={styles.textInput}
              value={provider}
              onChangeText={onChangeProvider}
              placeholder={destType === 'MOBILE_MONEY' ? 'M-Pesa / Airtel Money / Tigo Pesa' : 'CRDB / NMB / Stanbic'}
              placeholderTextColor={colors.textMuted}
            />

            <Text style={styles.inputLabel}>
              {destType === 'MOBILE_MONEY' ? 'Phone Number (+255...)' : 'Account Number'}
            </Text>
            <TextInput
              style={styles.textInput}
              value={rawAccountIdentifier}
              onChangeText={onChangeRawAccountIdentifier}
              placeholder={destType === 'MOBILE_MONEY' ? '+255712345678' : '015012345678'}
              placeholderTextColor={colors.textMuted}
              keyboardType={destType === 'MOBILE_MONEY' ? 'phone-pad' : 'numeric'}
            />

            <Text style={styles.inputLabel}>
              {translate("restaurant.earningsModals.registeredAccountName", language)}
            </Text>
            <TextInput
              style={styles.textInput}
              value={accountName}
              onChangeText={onChangeAccountName}
              placeholder={translate("restaurant.earningsModals.legalMerchantOwnerName", language)}
              placeholderTextColor={colors.textMuted}
            />

            <TouchableOpacity style={styles.checkboxRow} onPress={onToggleDefaultDest} activeOpacity={0.8}>
              <Ionicons
                name={isDefaultDest ? 'checkbox' : 'square-outline'}
                size={20}
                color={isDefaultDest ? colors.primary : colors.textMuted}
              />
              <Text style={styles.checkboxLabel}>
                {translate("restaurant.earningsModals.setAsPrimaryDefault", language)}
              </Text>
            </TouchableOpacity>

            {/* Owner Phone OTP Verification (required by server) */}
            <View style={{ marginTop: 8, gap: 6, padding: 10, borderRadius: 10, borderWidth: 1, borderColor: otpVerified ? colors.success : colors.border }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={[styles.inputLabel, { marginTop: 0 }]}>
                  {otpVerified
                    ? (translate("restaurant.earningsModals.ownerOtpVerified", language))
                    : (translate("restaurant.earningsModals.ownerPhoneOtp", language, { v0: ownerPhone || '—' }))}
                </Text>
                {!otpVerified && (
                  <TouchableOpacity onPress={handleSendOtp} disabled={otpBusy}>
                    <Text style={{ color: colors.primary, fontWeight: '800', fontSize: Typography.caption.fontSize }}>
                      {otpSent ? (translate("restaurant.earningsModals.resend", language)) : (translate("restaurant.earningsModals.sendOtp", language))}
                    </Text>
                  </TouchableOpacity>
                )}
              </View>
              {otpSent && !otpVerified && (
                <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                  <TextInput
                    style={[styles.textInput, { flex: 1, marginBottom: 0 }]}
                    value={otpCode}
                    onChangeText={setOtpCode}
                    placeholder="6-digit OTP"
                    placeholderTextColor={colors.textMuted}
                    keyboardType="number-pad"
                  />
                  <TouchableOpacity
                    style={[styles.confirmBtn, { paddingVertical: 8, paddingHorizontal: 12 }]}
                    onPress={handleVerifyOtp}
                    disabled={otpBusy || otpCode.trim().length < 4}
                  >
                    <Text style={styles.confirmBtnText}>{translate("restaurant.earningsModals.verify", language)}</Text>
                  </TouchableOpacity>
                </View>
              )}
              {otpErr ? <Text style={{ color: colors.error, fontSize: Typography.caption.fontSize, fontWeight: '700' }}>{otpErr}</Text> : null}
            </View>

            <View style={styles.modalActions}>
              <TouchableOpacity style={styles.cancelBtn} onPress={onCloseAddModal} disabled={isSavingDest}>
                <Text style={styles.cancelBtnText}>{translate("restaurant.branchManager.cancel", language)}</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.confirmBtn, { opacity: otpVerified && !isSavingDest ? 1 : 0.45 }]}
                onPress={onSaveDestination}
                disabled={isSavingDest || !otpVerified}
              >
                {isSavingDest ? (
                  <ActivityIndicator size="small" color={colors.onPrimary} />
                ) : (
                  <Text style={styles.confirmBtnText}>{translate("restaurant.earningsModals.saveDestination", language)}</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    )}

    {replacingDest && (
      <Modal visible={true} transparent={true} animationType="fade" onRequestClose={onCancelReplace}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Ionicons name="warning" size={24} color={colors.warning} />
                <Text style={styles.modalTitle}>{translate("restaurant.earningsModals.highRiskAction", language)}</Text>
              </View>
              <TouchableOpacity accessibilityLabel="Action" onPress={onCancelReplace}>
                <Ionicons name="close" size={24} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <Text style={styles.modalSub}>
              {translate("restaurant.earningsModals.replacingPayoutDestinationWill", language, { v0: replacingDest.provider, v1: replacingDest.maskedAccountIdentifier })}
            </Text>

            <View style={styles.modalActions}>
              <TouchableOpacity style={styles.cancelBtn} onPress={onCancelReplace}>
                <Text style={styles.cancelBtnText}>{translate("restaurant.branchManager.cancel", language)}</Text>
              </TouchableOpacity>

              <TouchableOpacity style={[styles.confirmBtn, { backgroundColor: colors.warning }]} onPress={onConfirmReplace}>
                <Text style={[styles.confirmBtnText, { color: colors.white }]}>
                  {translate("restaurant.earningsModals.proceedToReplace", language)}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    )}

    <ConfirmSheet
      visible={Boolean(pendingDisableDestId)}
      title={t('portalPayoutDestRemoveTitle')}
      message={t('portalPayoutDestRemoveMsg')}
      confirmLabel={t('portalConfirm')}
      cancelLabel={t('portalCancel')}
      confirmVariant="danger"
      onCancel={onCancelDisable}
      onConfirm={() => {
        if (pendingDisableDestId) {
          onConfirmDisable(pendingDisableDestId);
        }
      }}
    />
  </>
  );
};
