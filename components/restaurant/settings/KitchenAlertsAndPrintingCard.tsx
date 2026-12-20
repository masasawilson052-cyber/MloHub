import React, { useEffect, useState } from 'react';
import { Platform, StyleSheet, Switch, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useLanguage } from '../../../context/LanguageContext';
import { useTheme } from '../../../context/ThemeContext';
import {
  getSpokenAlertEnabled,
  setSpokenAlertEnabled,
} from '../../../services/orderAlertAudio';
import {
  getTicketPaperWidthMm,
  setTicketPaperWidthMm,
} from '../kitchen/KitchenTicketPrinter';
import { BatteryGuideModal } from '../alerts/BatteryGuideModal';
import { TellUsFeedbackModal } from '../../common/TellUsFeedbackModal';
import { Spacing } from '../../../theme/spacing';
import { Typography } from '../../../theme/typography';

export const KitchenAlertsAndPrintingCard: React.FC<{ restaurantId?: string }> = ({
  restaurantId,
}) => {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const [spokenEnabled, setSpokenEnabled] = useState(true);
  const [paperWidth, setPaperWidth] = useState<58 | 80>(80);
  const [showBatteryGuide, setShowBatteryGuide] = useState(false);
  const [showTellUs, setShowTellUs] = useState(false);

  useEffect(() => {
    void getSpokenAlertEnabled().then(setSpokenEnabled);
    void getTicketPaperWidthMm().then(setPaperWidth);
  }, []);

  return (
    <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <Text style={[styles.title, { color: colors.textPrimary }]}>
        {t('portal.alertsSettings.title')}
      </Text>

      <View style={styles.row}>
        <View style={{ flex: 1 }}>
          <Text style={[styles.label, { color: colors.textPrimary }]}>
            {t('portal.alertsSettings.spokenLabel')}
          </Text>
          <Text style={[styles.sub, { color: colors.textSecondary }]}>
            {t('portal.alertsSettings.spokenSub')}
          </Text>
        </View>
        <Switch
          value={spokenEnabled}
          onValueChange={(next) => {
            setSpokenEnabled(next);
            void setSpokenAlertEnabled(next);
          }}
        />
      </View>

      <View style={styles.row}>
        <View style={{ flex: 1 }}>
          <Text style={[styles.label, { color: colors.textPrimary }]}>
            {t('portal.alertsSettings.paperWidthLabel')}
          </Text>
          <Text style={[styles.sub, { color: colors.textSecondary }]}>
            {t('portal.alertsSettings.paperWidthSub')}
          </Text>
        </View>
        <View style={styles.chips}>
          {([58, 80] as const).map((mm) => {
            const active = paperWidth === mm;
            return (
              <TouchableOpacity
                key={mm}
                accessibilityRole="button"
                style={[
                  styles.chip,
                  { borderColor: active ? colors.primary : colors.border, backgroundColor: active ? colors.primarySoft : colors.surface },
                ]}
                onPress={() => {
                  setPaperWidth(mm);
                  void setTicketPaperWidthMm(mm);
                }}
              >
                <Text style={[styles.chipText, { color: active ? colors.primary : colors.textPrimary }]}>
                  {`${mm}mm`}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      {Platform.OS === 'android' && (
        <TouchableOpacity
          accessibilityRole="button"
          style={[styles.guideBtn, { backgroundColor: colors.surface, borderColor: colors.border }]}
          onPress={() => setShowBatteryGuide(true)}
        >
          <Ionicons name="battery-charging-outline" size={18} color={colors.primary} />
          <Text style={[styles.guideBtnText, { color: colors.textPrimary }]}>
            {t('portal.batteryGuide.title')}
          </Text>
        </TouchableOpacity>
      )}

      <BatteryGuideModal
        visible={showBatteryGuide}
        restaurantId={restaurantId}
        onClose={() => setShowBatteryGuide(false)}
      />

      <TouchableOpacity
        accessibilityRole="button"
        style={[styles.guideBtn, { backgroundColor: colors.surface, borderColor: colors.border }]}
        onPress={() => setShowTellUs(true)}
      >
        <Ionicons name="chatbox-ellipses-outline" size={18} color={colors.primary} />
        <Text style={[styles.guideBtnText, { color: colors.textPrimary }]}>
          {t('pilotFeedback.title')}
        </Text>
      </TouchableOpacity>

      <TellUsFeedbackModal visible={showTellUs} onClose={() => setShowTellUs(false)} />
    </View>
  );
};

const styles = StyleSheet.create({
  card: { padding: Spacing.md, borderRadius: 14, borderWidth: 1, gap: 14, marginBottom: Spacing.md },
  title: { ...Typography.heading3, fontWeight: '700' },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  label: { ...Typography.bodySmall, fontWeight: '700' },
  sub: { ...Typography.caption },
  chips: { flexDirection: 'row', gap: 8 },
  chip: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8, borderWidth: 1 },
  chipText: { ...Typography.caption, fontWeight: '700' },
  guideBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, padding: 12, borderRadius: 10, borderWidth: 1 },
  guideBtnText: { ...Typography.bodySmall, fontWeight: '700' },
});
