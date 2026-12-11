import React, { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, Modal, TextInput, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ConfirmSheet } from '../../ui/ConfirmSheet';
import { MerchantPayoutDestination, PayoutDestinationType } from '../../../types/domain';
import { ThemeColors } from '../../../theme/palettes';
import { useAuth } from '../../../context/AuthContext';
import { supabase } from '../../../lib/supabase';
import { EarningsPayoutStyles } from './earningsModalStyles';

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
      setOtpErr(language === 'sw' ? 'Namba ya simu ya mmiliki haijapatikana.' : 'Owner phone number not found.');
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
                {language === 'sw' ? 'Ongeza Akaunti ya Malipo' : 'Add Payout Destination'}
              </Text>
              <TouchableOpacity onPress={onCloseAddModal}>
                <Ionicons name="close" size={24} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <Text style={styles.modalSub}>
              {language === 'sw'
                ? 'Akaunti mpya hupitia ulinzi wa saa 24 kabla ya kupokea malipo na inahitaji OTP ya mmiliki.'
                : 'New payout numbers have a 24-hour cooling hold and require owner phone OTP verification.'}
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
              {language === 'sw' ? 'Jina Lililosajiliwa la Akaunti' : 'Registered Account Name'}
            </Text>
            <TextInput
              style={styles.textInput}
              value={accountName}
              onChangeText={onChangeAccountName}
              placeholder={language === 'sw' ? 'Jina la mmiliki au biashara' : 'Legal merchant / owner name'}
              placeholderTextColor={colors.textMuted}
            />

            <TouchableOpacity style={styles.checkboxRow} onPress={onToggleDefaultDest} activeOpacity={0.8}>
              <Ionicons
                name={isDefaultDest ? 'checkbox' : 'square-outline'}
                size={20}
                color={isDefaultDest ? colors.primary : colors.textMuted}
              />
              <Text style={styles.checkboxLabel}>
                {language === 'sw' ? 'Weka kama akaunti kuu ya kupokea malipo' : 'Set as primary default destination'}
              </Text>
            </TouchableOpacity>

            {/* Owner Phone OTP Verification (required by server) */}
            <View style={{ marginTop: 8, gap: 6, padding: 10, borderRadius: 10, borderWidth: 1, borderColor: otpVerified ? '#16A34A' : colors.border }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={[styles.inputLabel, { marginTop: 0 }]}>
                  {otpVerified
                    ? (language === 'sw' ? 'OTP ya mmiliki imethibitishwa' : 'Owner OTP verified')
                    : (language === 'sw' ? `Thibitisha OTP ya mmiliki (${ownerPhone || '—'})` : `Owner phone OTP (${ownerPhone || '—'})`)}
                </Text>
                {!otpVerified && (
                  <TouchableOpacity onPress={handleSendOtp} disabled={otpBusy}>
                    <Text style={{ color: colors.primary, fontWeight: '800', fontSize: 12 }}>
                      {otpSent ? (language === 'sw' ? 'Tuma tena' : 'Resend') : (language === 'sw' ? 'Tuma OTP' : 'Send OTP')}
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
                    <Text style={styles.confirmBtnText}>{language === 'sw' ? 'Thibitisha' : 'Verify'}</Text>
                  </TouchableOpacity>
                </View>
              )}
              {otpErr ? <Text style={{ color: '#DC2626', fontSize: 11, fontWeight: '700' }}>{otpErr}</Text> : null}
            </View>

            <View style={styles.modalActions}>
              <TouchableOpacity style={styles.cancelBtn} onPress={onCloseAddModal} disabled={isSavingDest}>
                <Text style={styles.cancelBtnText}>{language === 'sw' ? 'Ghairi' : 'Cancel'}</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.confirmBtn, { opacity: otpVerified && !isSavingDest ? 1 : 0.45 }]}
                onPress={onSaveDestination}
                disabled={isSavingDest || !otpVerified}
              >
                {isSavingDest ? (
                  <ActivityIndicator size="small" color={colors.onPrimary} />
                ) : (
                  <Text style={styles.confirmBtnText}>{language === 'sw' ? 'Hifadhi Akaunti' : 'Save Destination'}</Text>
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
                <Text style={styles.modalTitle}>{language === 'sw' ? 'Tahadhari ya Kusalimisha' : 'High-Risk Action'}</Text>
              </View>
              <TouchableOpacity onPress={onCancelReplace}>
                <Ionicons name="close" size={24} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <Text style={styles.modalSub}>
              {language === 'sw'
                ? `Kubadilisha akaunti ya malipo ya "${replacingDest.provider} (${replacingDest.maskedAccountIdentifier})" kutahitaji uthibitisho na kutaelekeza malipo yote yajayo kwenye akaunti mpya.`
                : `Replacing payout destination "${replacingDest.provider} (${replacingDest.maskedAccountIdentifier})" will redirect all future automated settlements. You will be prompted to register the new destination.`}
            </Text>

            <View style={styles.modalActions}>
              <TouchableOpacity style={styles.cancelBtn} onPress={onCancelReplace}>
                <Text style={styles.cancelBtnText}>{language === 'sw' ? 'Ghairi' : 'Cancel'}</Text>
              </TouchableOpacity>

              <TouchableOpacity style={[styles.confirmBtn, { backgroundColor: colors.warning }]} onPress={onConfirmReplace}>
                <Text style={[styles.confirmBtnText, { color: colors.white }]}>
                  {language === 'sw' ? 'Endelea Kubadilisha' : 'Proceed to Replace'}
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
