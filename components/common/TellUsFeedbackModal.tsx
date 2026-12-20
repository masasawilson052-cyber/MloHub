import React, { useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { useToast } from '../../context/ToastContext';
import { getAppPlatformVariant } from '../../lib/appVariant';
import { supabase } from '../../lib/supabase';
import { Spacing } from '../../theme/spacing';
import { Typography } from '../../theme/typography';

export interface TellUsFeedbackModalProps {
  visible: boolean;
  onClose: () => void;
}

export const TellUsFeedbackModal: React.FC<TellUsFeedbackModalProps> = ({
  visible,
  onClose,
}) => {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const { showToast } = useToast();
  const [message, setMessage] = useState('');
  const [screenshotUrl, setScreenshotUrl] = useState('');
  const [busy, setBusy] = useState(false);

  if (!visible) return null;

  const handleSubmit = async () => {
    if (message.trim().length < 3) {
      showToast({ type: 'error', message: t('pilotFeedback.tooShort') });
      return;
    }
    setBusy(true);
    try {
      const { error } = await supabase.rpc('submit_pilot_feedback_secure', {
        p_message: message.trim(),
        p_screenshot_url: screenshotUrl.trim() || null,
        p_app_variant: getAppPlatformVariant(),
      });
      if (error) throw new Error(error.message);
      setMessage('');
      setScreenshotUrl('');
      showToast({ type: 'success', message: t('pilotFeedback.sent') });
      onClose();
    } catch (err: any) {
      showToast({ type: 'error', message: err?.message || t('pilotFeedback.failed') });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View style={styles.header}>
            <Text style={[styles.title, { color: colors.textPrimary }]}>
              {t('pilotFeedback.title')}
            </Text>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel={t('restPageBack')} onPress={onClose}>
              <Ionicons name="close" size={22} color={colors.textPrimary} />
            </TouchableOpacity>
          </View>
          <Text style={[styles.sub, { color: colors.textSecondary }]}>
            {t('pilotFeedback.subtitle')}
          </Text>
          <TextInput
            style={[styles.textArea, { backgroundColor: colors.inputBackground, borderColor: colors.border, color: colors.textPrimary }]}
            value={message}
            onChangeText={setMessage}
            multiline
            numberOfLines={4}
            placeholder={t('pilotFeedback.placeholder')}
            placeholderTextColor={colors.inputPlaceholder}
          />
          <TextInput
            style={[styles.input, { backgroundColor: colors.inputBackground, borderColor: colors.border, color: colors.textPrimary }]}
            value={screenshotUrl}
            onChangeText={setScreenshotUrl}
            placeholder={t('pilotFeedback.screenshotPlaceholder')}
            placeholderTextColor={colors.inputPlaceholder}
          />
          <TouchableOpacity
            accessibilityRole="button"
            disabled={busy}
            style={[styles.btn, { backgroundColor: colors.primary }]}
            onPress={() => void handleSubmit()}
          >
            {busy ? <ActivityIndicator color={colors.onPrimary} /> : (
              <Text style={[styles.btnText, { color: colors.onPrimary }]}>
                {t('pilotFeedback.submit')}
              </Text>
            )}
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', padding: Spacing.md },
  card: { borderRadius: 16, borderWidth: 1, padding: Spacing.lg, gap: 12 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  title: { ...Typography.heading3, fontWeight: '700' },
  sub: { ...Typography.caption },
  textArea: { borderWidth: 1, borderRadius: 10, padding: 12, minHeight: 96, textAlignVertical: 'top', ...Typography.bodySmall },
  input: { borderWidth: 1, borderRadius: 10, padding: 12, ...Typography.bodySmall },
  btn: { minHeight: 48, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  btnText: { ...Typography.bodySmall, fontWeight: '700' },
});
