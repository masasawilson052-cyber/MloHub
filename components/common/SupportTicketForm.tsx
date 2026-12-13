import { Typography } from '../../theme/typography';
import React, { useState } from 'react';
import { View, Text, StyleSheet, TextInput, TouchableOpacity, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { useToast } from '../../context/ToastContext';
import { PlatformSwitchesRepository } from '../../repositories/platformSwitches.repository';
import { translate } from '../../i18n/translate';

interface SupportTicketFormProps {
  orderId?: string | null;
  orderNumber?: string | null;
  onSubmitted?: (ticketId?: string) => void;
}

export const SupportTicketForm: React.FC<SupportTicketFormProps> = ({
  orderId,
  orderNumber,
  onSubmitted,
}) => {
  const { colors } = useTheme();
  const { language } = useLanguage();
  const { showToast } = useToast();
  const isSw = language === 'sw';

  const [subject, setSubject] = useState(
    orderNumber
      ? translate("common.supportTicketForm.helpWithOrder", isSw ? 'sw' : 'en', { v0: orderNumber })
      : ''
  );
  const [message, setMessage] = useState('');
  const [contactInfo, setContactInfo] = useState('');
  const [sending, setSending] = useState(false);
  const [sentId, setSentId] = useState<string | null>(null);

  const handleSubmit = async () => {
    if (subject.trim().length < 3 || message.trim().length < 5) {
      showToast({
        message: translate("common.supportTicketForm.pleaseEnterASubject", isSw ? 'sw' : 'en'),
        type: 'error',
      });
      return;
    }
    setSending(true);
    try {
      const res = await PlatformSwitchesRepository.createSupportTicket({
        subject,
        message,
        orderId,
        contactInfo,
      });
      if (!res.success) {
        showToast({
          message: res.error || (translate("common.supportTicketForm.couldNotSendMessage", isSw ? 'sw' : 'en')),
          type: 'error',
        });
        return;
      }
      setSentId(res.ticketId || 'ok');
      setMessage('');
      showToast({
        message: translate("common.supportTicketForm.messageReceivedOurSupport", isSw ? 'sw' : 'en'),
        type: 'success',
      });
      onSubmitted?.(res.ticketId);
    } finally {
      setSending(false);
    }
  };

  if (sentId) {
    return (
      <View style={[styles.doneBox, { backgroundColor: colors.successSoft, borderColor: colors.success }]}>
        <Ionicons name="checkmark-circle" size={24} color={colors.success} />
        <Text style={[styles.doneTitle, { color: colors.success }]}>
          {translate("common.supportTicketForm.messageSent", isSw ? 'sw' : 'en')}
        </Text>
        <Text style={[styles.doneSub, { color: colors.textSecondary }]}>
          {translate("common.supportTicketForm.ourMlohubSupportTeam", isSw ? 'sw' : 'en')}
        </Text>
      </View>
    );
  }

  return (
    <View style={[styles.card, { backgroundColor: colors.appBackground, borderColor: colors.border }]}>
      <Text style={[styles.title, { color: colors.textPrimary }]}>
        {translate("common.supportTicketForm.sendUsAMessage", isSw ? 'sw' : 'en')}
      </Text>
      <Text style={[styles.sub, { color: colors.textSecondary }]}>
        {translate("common.supportTicketForm.writeYourQuestionBelow", isSw ? 'sw' : 'en')}
      </Text>

      <Text style={[styles.label, { color: colors.textSecondary }]}>
        {translate("common.supportTicketForm.subject", isSw ? 'sw' : 'en')}
      </Text>
      <TextInput
        style={[
          styles.input,
          { backgroundColor: colors.card, borderColor: colors.border, color: colors.textPrimary },
        ]}
        value={subject}
        onChangeText={setSubject}
        placeholder={translate("common.supportTicketForm.eGPaymentOr", isSw ? 'sw' : 'en')}
        placeholderTextColor={colors.textMuted}
      />

      <Text style={[styles.label, { color: colors.textSecondary }]}>
        {translate("common.supportTicketForm.yourMessage", isSw ? 'sw' : 'en')}
      </Text>
      <TextInput
        style={[
          styles.input,
          styles.textArea,
          { backgroundColor: colors.card, borderColor: colors.border, color: colors.textPrimary },
        ]}
        value={message}
        onChangeText={setMessage}
        multiline
        numberOfLines={4}
        placeholder={translate("common.supportTicketForm.describeHowWeCan", isSw ? 'sw' : 'en')}
        placeholderTextColor={colors.textMuted}
      />

      <Text style={[styles.label, { color: colors.textSecondary }]}>
        {translate("common.supportTicketForm.callbackPhoneOptional", isSw ? 'sw' : 'en')}
      </Text>
      <TextInput
        style={[
          styles.input,
          { backgroundColor: colors.card, borderColor: colors.border, color: colors.textPrimary },
        ]}
        value={contactInfo}
        onChangeText={setContactInfo}
        placeholder="+255 7XX XXX XXX"
        placeholderTextColor={colors.textMuted}
      />

      <TouchableOpacity
        disabled={sending}
        style={[styles.btn, { backgroundColor: colors.primary }]}
        onPress={() => void handleSubmit()}
      >
        {sending ? (
          <ActivityIndicator size="small" color={colors.onPrimary} />
        ) : (
          <Text style={[styles.btnText, { color: colors.onPrimary }]}>
            {translate("common.supportTicketForm.sendMessage", isSw ? 'sw' : 'en')}
          </Text>
        )}
      </TouchableOpacity>
    </View>
  );
};

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 12, padding: 14, gap: 8, marginBottom: 12 },
  title: { fontSize: Typography.body.fontSize, fontWeight: '800' },
  sub: { fontSize: Typography.bodySmall.fontSize, lineHeight: 18 },
  label: { fontSize: Typography.caption.fontSize, fontWeight: '700', marginTop: 2 },
  input: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, fontSize: Typography.bodySmall.fontSize },
  textArea: { minHeight: 84, textAlignVertical: 'top' },
  btn: { paddingVertical: 11, borderRadius: 8, alignItems: 'center', marginTop: 4 },
  btnText: { fontSize: Typography.bodySmall.fontSize, fontWeight: '800' },
  doneBox: { borderWidth: 1, borderRadius: 12, padding: 16, alignItems: 'center', gap: 6, marginBottom: 12 },
  doneTitle: { fontSize: Typography.body.fontSize, fontWeight: '800' },
  doneSub: { fontSize: Typography.bodySmall.fontSize, textAlign: 'center' },
});
