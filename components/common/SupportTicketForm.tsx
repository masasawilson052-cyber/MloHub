import React, { useState } from 'react';
import { View, Text, StyleSheet, TextInput, TouchableOpacity, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { useToast } from '../../context/ToastContext';
import { PlatformSwitchesRepository } from '../../repositories/platformSwitches.repository';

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
      ? isSw
        ? `Msaada wa agizo ${orderNumber}`
        : `Help with order ${orderNumber}`
      : ''
  );
  const [message, setMessage] = useState('');
  const [contactInfo, setContactInfo] = useState('');
  const [sending, setSending] = useState(false);
  const [sentId, setSentId] = useState<string | null>(null);

  const handleSubmit = async () => {
    if (subject.trim().length < 3 || message.trim().length < 5) {
      showToast({
        message: isSw
          ? 'Tafadhali jaza kichwa cha ujumbe na maelezo.'
          : 'Please enter a subject and your message.',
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
          message: res.error || (isSw ? 'Imeshindikana kutuma ujumbe.' : 'Could not send message.'),
          type: 'error',
        });
        return;
      }
      setSentId(res.ticketId || 'ok');
      setMessage('');
      showToast({
        message: isSw
          ? 'Ujumbe wako umepokelewa. Tutakujibu hivi karibuni.'
          : 'Message received. Our support team will reply soon.',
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
          {isSw ? 'Ujumbe umetumwa!' : 'Message sent!'}
        </Text>
        <Text style={[styles.doneSub, { color: colors.textSecondary }]}>
          {isSw
            ? 'Timu yetu ya MloHub imeupokea na itawasiliana nawe.'
            : 'Our MloHub support team has received your ticket and will follow up.'}
        </Text>
      </View>
    );
  }

  return (
    <View style={[styles.card, { backgroundColor: colors.appBackground, borderColor: colors.border }]}>
      <Text style={[styles.title, { color: colors.textPrimary }]}>
        {isSw ? 'Tutumie ujumbe' : 'Send us a message'}
      </Text>
      <Text style={[styles.sub, { color: colors.textSecondary }]}>
        {isSw
          ? 'Andika tatizo lako hapa chini na timu ya MloHub itakusaidia moja kwa moja.'
          : 'Write your question below and the MloHub admin desk will assist you.'}
      </Text>

      <Text style={[styles.label, { color: colors.textSecondary }]}>
        {isSw ? 'Kichwa cha habari' : 'Subject'}
      </Text>
      <TextInput
        style={[
          styles.input,
          { backgroundColor: colors.card, borderColor: colors.border, color: colors.textPrimary },
        ]}
        value={subject}
        onChangeText={setSubject}
        placeholder={isSw ? 'Mf. Malipo au agizo limechelewa' : 'e.g. Payment or delayed order'}
        placeholderTextColor={colors.textMuted}
      />

      <Text style={[styles.label, { color: colors.textSecondary }]}>
        {isSw ? 'Ujumbe wako' : 'Your message'}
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
        placeholder={isSw ? 'Eleza jinsi tunaweza kukusaidia...' : 'Describe how we can help...'}
        placeholderTextColor={colors.textMuted}
      />

      <Text style={[styles.label, { color: colors.textSecondary }]}>
        {isSw ? 'Namba ya simu ya mawasiliano (hiari)' : 'Callback phone (optional)'}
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
            {isSw ? 'Tuma ujumbe' : 'Send message'}
          </Text>
        )}
      </TouchableOpacity>
    </View>
  );
};

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 12, padding: 14, gap: 8, marginBottom: 12 },
  title: { fontSize: 15, fontWeight: '800' },
  sub: { fontSize: 12.5, lineHeight: 18 },
  label: { fontSize: 12, fontWeight: '700', marginTop: 2 },
  input: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, fontSize: 13 },
  textArea: { minHeight: 84, textAlignVertical: 'top' },
  btn: { paddingVertical: 11, borderRadius: 8, alignItems: 'center', marginTop: 4 },
  btnText: { fontSize: 13.5, fontWeight: '800' },
  doneBox: { borderWidth: 1, borderRadius: 12, padding: 16, alignItems: 'center', gap: 6, marginBottom: 12 },
  doneTitle: { fontSize: 15, fontWeight: '800' },
  doneSub: { fontSize: 12.5, textAlign: 'center' },
});
