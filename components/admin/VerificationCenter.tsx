import { Typography } from '../../theme/typography';
import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity } from 'react-native';
import { RestaurantEntity } from '../../types/entities';
import { PlatformSettingsRepository } from '../../repositories/platformSettings.repository';
import { serverNow } from '../../utils/eatTime';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { useToast } from '../../context/ToastContext';
import { translate } from '../../i18n/translate';

interface VerificationCenterProps {
  restaurants: RestaurantEntity[];
  onTriggerReverification?: (restaurantId: string) => Promise<void>;
  language?: 'en' | 'sw';
}

export const VerificationCenter: React.FC<VerificationCenterProps> = ({
  restaurants,
  onTriggerReverification,
}) => {
  const { colors } = useTheme();
  const { language, t } = useLanguage();
  const { showToast } = useToast();
  const isSw = language === 'sw';

  const [freshDays, setFreshDays] = useState(7);
  const [filter, setFilter] = useState<'ALL' | 'FRESH' | 'STALE'>('ALL');
  const [sendingId, setSendingId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    PlatformSettingsRepository.getOperationalSettings()
      .then((s) => {
        if (active && s.freshDays) setFreshDays(s.freshDays);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const cutoffMs = serverNow() - freshDays * 86400 * 1000;
  const rows = restaurants.filter((r) => {
    const last = (r as any).lastVerifiedAt ? new Date((r as any).lastVerifiedAt).getTime() : 0;
    const isFresh = last >= cutoffMs;
    if (filter === 'FRESH') return isFresh;
    if (filter === 'STALE') return !isFresh;
    return true;
  });

  const sendReminder = async (r: RestaurantEntity) => {
    if (!onTriggerReverification) return;
    setSendingId(r.id);
    try {
      await onTriggerReverification(r.id);
      showToast({
        message: translate("admin.verificationCenter.verificationReminderSentTo", isSw ? 'sw' : 'en', { v0: r.name }),
        type: 'success',
      });
    } catch (e: any) {
      showToast({ message: e?.message || t('adminActionFailed'), type: 'error' });
    } finally {
      setSendingId(null);
    }
  };

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.appBackground }}
      contentContainerStyle={styles.content}
    >
      <Text style={[styles.title, { color: colors.textPrimary }]}>{t('adminTabVerification')}</Text>
      <View style={styles.chipRow}>
        {(['ALL', 'STALE', 'FRESH'] as const).map((f) => (
          <TouchableOpacity
            key={f}
            style={[styles.chip, { backgroundColor: filter === f ? colors.primary : colors.card, borderColor: colors.border }]}
            onPress={() => setFilter(f)}
          >
            <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '800', color: filter === f ? colors.onPrimary : colors.textPrimary }}>{f}</Text>
          </TouchableOpacity>
        ))}
      </View>

      {rows.map((r) => {
        const last = (r as any).lastVerifiedAt ? new Date((r as any).lastVerifiedAt).getTime() : 0;
        const isFresh = last >= cutoffMs;
        return (
          <View key={r.id} style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={styles.rowTop}>
              <View style={{ flex: 1 }}>
                <Text style={{ fontWeight: '800', color: colors.textPrimary }}>{r.name}</Text>
                <Text style={{ fontSize: Typography.caption.fontSize, color: isFresh ? colors.success : colors.warning }}>
                  {isFresh ? (translate("admin.verificationCenter.fresh", isSw ? 'sw' : 'en')) : (translate("admin.verificationCenter.needsVerification", isSw ? 'sw' : 'en'))}
                </Text>
              </View>
              {onTriggerReverification && (
                <TouchableOpacity
                  disabled={sendingId === r.id}
                  style={[styles.btn, { backgroundColor: colors.primary }]}
                  onPress={() => void sendReminder(r)}
                >
                  <Text style={styles.btnText}>
                    {sendingId === r.id ? '...' : translate("admin.verificationCenter.remind", isSw ? 'sw' : 'en')}
                  </Text>
                </TouchableOpacity>
              )}
            </View>
          </View>
        );
      })}
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  content: { padding: 16, gap: 12, paddingBottom: 40 },
  title: { fontSize: Typography.heading.fontSize, fontWeight: '900' },
  chipRow: { flexDirection: 'row', gap: 8 },
  chip: { borderWidth: 1, borderRadius: 99, paddingHorizontal: 12, paddingVertical: 6 },
  card: { borderWidth: 1, borderRadius: 10, padding: 12 },
  rowTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  btn: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8 },
  btnText: { fontSize: Typography.caption.fontSize, fontWeight: '800' },
});
