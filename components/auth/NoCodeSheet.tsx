import React, { useMemo } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { useFeatureFlag } from '../../lib/featureFlags';
import { ThemeColors } from '../../theme/palettes';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Typography } from '../../theme/typography';
import { formatCountdownMMSS } from '../../utils/paymentCountdown';
import { BottomSheet, Button } from '../ui';

export interface NoCodeSheetProps {
  visible: boolean;
  onClose: () => void;
  maskedPhone: string;
  cooldownSeconds: number;
  onSendAgain: () => void;
  onChangeNumber: () => void;
}

export const NoCodeSheet: React.FC<NoCodeSheetProps> = ({
  visible,
  onClose,
  maskedPhone,
  cooldownSeconds,
  onSendAgain,
  onChangeNumber,
}) => {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const whatsappEnabled = useFeatureFlag('otp_whatsapp');
  const voiceEnabled = useFeatureFlag('otp_voice');

  const ready = cooldownSeconds <= 0;

  return (
    <BottomSheet visible={visible} onClose={onClose} title={t('authNoCodeTitle')} maxHeightRatio={0.6}>
      <Text style={styles.body}>{t('authNoCodeBody').replace('{phone}', maskedPhone)}</Text>

      <View style={styles.actions}>
        <View style={styles.sendWrap}>
          <Button
            title={
              ready
                ? t('authNoCodeSendAgain')
                : `${t('authNoCodeSendAgain')} (${formatCountdownMMSS(cooldownSeconds)})`
            }
            onPress={onSendAgain}
            disabled={!ready}
            variant="primary"
            fullWidth
          />
          {ready ? (
            <View style={styles.readyBadge}>
              <Text style={styles.readyText}>{t('authNoCodeReadyNow')}</Text>
            </View>
          ) : null}
        </View>

        {whatsappEnabled ? (
          <Button title={t('authNoCodeWhatsapp')} onPress={onSendAgain} variant="secondary" fullWidth />
        ) : null}

        {voiceEnabled ? (
          <Button title={t('authNoCodeVoice')} onPress={onSendAgain} variant="secondary" fullWidth />
        ) : null}

        <TouchableOpacity style={styles.changeBtn} onPress={onChangeNumber} accessibilityRole="button">
          <Text style={styles.changeText}>{t('authNoCodeWrongNumber')}</Text>
        </TouchableOpacity>
      </View>
    </BottomSheet>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    body: { ...Typography.body, color: colors.textSecondary, marginBottom: Spacing.lg },
    actions: { gap: Spacing.sm, paddingBottom: Spacing.sm },
    sendWrap: { gap: 6 },
    readyBadge: { alignSelf: 'flex-start', backgroundColor: colors.successSoft, paddingHorizontal: 8, paddingVertical: 3, borderRadius: Radii.pill },
    readyText: { ...Typography.caption, color: colors.success, fontWeight: '700' },
    changeBtn: { alignItems: 'center', paddingVertical: Spacing.sm },
    changeText: { ...Typography.labelLarge, color: colors.primary },
  });
