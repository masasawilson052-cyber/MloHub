import { Typography } from '../../../theme/typography';
import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, StyleSheet, TextInput, TouchableOpacity, ActivityIndicator } from 'react-native';
import { useTheme } from '../../../context/ThemeContext';
import { useLanguage } from '../../../context/LanguageContext';
import { useToast } from '../../../context/ToastContext';
import {
  PlatformAnnouncementsRepository,
  PlatformAnnouncement,
} from '../../../repositories/platformAnnouncements.repository';
import { translate } from '../../../i18n/translate';

export const AnnouncementsTab: React.FC = () => {
  const { colors } = useTheme();
  const { language, t } = useLanguage();
  const { showToast } = useToast();
  const isSw = language === 'sw';

  const [titleEn, setTitleEn] = useState('');
  const [titleSw, setTitleSw] = useState('');
  const [bodyEn, setBodyEn] = useState('');
  const [bodySw, setBodySw] = useState('');
  const [audience, setAudience] = useState<'ALL' | 'CUSTOMERS' | 'RESTAURANTS'>('ALL');
  const [priority, setPriority] = useState<'NORMAL' | 'HIGH' | 'URGENT'>('NORMAL');
  const [sending, setSending] = useState(false);
  const [loading, setLoading] = useState(true);
  const [list, setList] = useState<PlatformAnnouncement[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setList(await PlatformAnnouncementsRepository.listAllForAdmin());
    } catch (e: any) {
      showToast({ message: e?.message || t('adminActionFailed'), type: 'error' });
    } finally {
      setLoading(false);
    }
  }, [showToast, t]);

  useEffect(() => {
    void load();
  }, [load]);

  const handlePublish = async () => {
    if (!titleEn.trim() || !bodyEn.trim()) {
      showToast({
        message: translate("admin.announcements.pleaseEnterTitleAnd", isSw ? 'sw' : 'en'),
        type: 'error',
      });
      return;
    }
    setSending(true);
    try {
      await PlatformAnnouncementsRepository.publishAnnouncement({
        titleEn: titleEn.trim(),
        titleSw: titleSw.trim() || undefined,
        bodyEn: bodyEn.trim(),
        bodySw: bodySw.trim() || undefined,
        targetAudience: audience,
        priority,
      });
      setTitleEn('');
      setTitleSw('');
      setBodyEn('');
      setBodySw('');
      showToast({ message: t('adminActionSuccess'), type: 'success' });
      await load();
    } catch (e: any) {
      showToast({ message: e?.message || t('adminActionFailed'), type: 'error' });
    } finally {
      setSending(false);
    }
  };

  const handleDeactivate = async (id: string) => {
    try {
      await PlatformAnnouncementsRepository.deactivateAnnouncement(id);
      showToast({ message: t('adminActionSuccess'), type: 'success' });
      await load();
    } catch (e: any) {
      showToast({ message: e?.message || t('adminActionFailed'), type: 'error' });
    }
  };

  return (
    <View style={styles.wrap}>
      <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <Text style={[styles.heading, { color: colors.textPrimary }]}>
          {translate("admin.announcements.newPlatformAnnouncement", isSw ? 'sw' : 'en')}
        </Text>
        <TextInput
          style={[styles.input, { backgroundColor: colors.inputBackground, borderColor: colors.border, color: colors.textPrimary }]}
          value={titleEn}
          onChangeText={setTitleEn}
          placeholder={translate("admin.announcements.titleEn", isSw ? 'sw' : 'en')}
          placeholderTextColor={colors.inputPlaceholder}
        />
        <TextInput
          style={[styles.input, { backgroundColor: colors.inputBackground, borderColor: colors.border, color: colors.textPrimary }]}
          value={titleSw}
          onChangeText={setTitleSw}
          placeholder={translate("admin.announcements.titleSwOptional", isSw ? 'sw' : 'en')}
          placeholderTextColor={colors.inputPlaceholder}
        />
        <TextInput
          style={[styles.input, { backgroundColor: colors.inputBackground, borderColor: colors.border, color: colors.textPrimary }]}
          value={bodyEn}
          onChangeText={setBodyEn}
          placeholder={translate("admin.announcements.messageEn", isSw ? 'sw' : 'en')}
          placeholderTextColor={colors.inputPlaceholder}
          multiline
        />
        <TextInput
          style={[styles.input, { backgroundColor: colors.inputBackground, borderColor: colors.border, color: colors.textPrimary }]}
          value={bodySw}
          onChangeText={setBodySw}
          placeholder={translate("admin.announcements.messageSwOptional", isSw ? 'sw' : 'en')}
          placeholderTextColor={colors.inputPlaceholder}
          multiline
        />
        <View style={styles.chipRow}>
          {(['ALL', 'CUSTOMERS', 'RESTAURANTS'] as const).map((a) => (
            <TouchableOpacity
              key={a}
              style={[styles.chip, { backgroundColor: audience === a ? colors.primary : colors.surfaceInteractive, borderColor: colors.border }]}
              onPress={() => setAudience(a)}
            >
              <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '700', color: audience === a ? colors.onPrimary : colors.textPrimary }}>{a}</Text>
            </TouchableOpacity>
          ))}
          {(['NORMAL', 'HIGH', 'URGENT'] as const).map((p) => (
            <TouchableOpacity
              key={p}
              style={[styles.chip, { backgroundColor: priority === p ? colors.warning : colors.surfaceInteractive, borderColor: colors.border }]}
              onPress={() => setPriority(p)}
            >
              <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '700', color: priority === p ? colors.onPrimary : colors.textPrimary }}>{p}</Text>
            </TouchableOpacity>
          ))}
        </View>
        <TouchableOpacity disabled={sending} style={[styles.btn, { backgroundColor: colors.primary }]} onPress={handlePublish}>
          <Text style={styles.btnText}>{sending ? '...' : translate("admin.announcements.publishBroadcast", isSw ? 'sw' : 'en')}</Text>
        </TouchableOpacity>
      </View>

      {loading ? (
        <ActivityIndicator color={colors.primary} />
      ) : (
        list.map((ann) => (
          <View key={ann.id} style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={styles.rowTop}>
              <Text style={[styles.heading, { color: colors.textPrimary, flex: 1 }]}>
                {isSw && ann.titleSw ? ann.titleSw : ann.titleEn}
              </Text>
              {ann.isActive && (
                <TouchableOpacity onPress={() => handleDeactivate(ann.id)}>
                  <Text style={{ color: colors.danger, fontSize: Typography.caption.fontSize, fontWeight: '800' }}>
                    {translate("admin.announcements.deactivate", isSw ? 'sw' : 'en')}
                  </Text>
                </TouchableOpacity>
              )}
            </View>
            <Text style={{ color: colors.textSecondary, fontSize: Typography.bodySmall.fontSize }}>
              {isSw && ann.bodySw ? ann.bodySw : ann.bodyEn}
            </Text>
          </View>
        ))
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: { gap: 12 },
  card: { borderWidth: 1, borderRadius: 12, padding: 14, gap: 8 },
  heading: { fontSize: Typography.body.fontSize, fontWeight: '800' },
  input: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, fontSize: Typography.bodySmall.fontSize },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { borderWidth: 1, borderRadius: 99, paddingHorizontal: 9, paddingVertical: 5 },
  btn: { paddingVertical: 10, borderRadius: 8, alignItems: 'center' },
  btnText: { fontSize: Typography.bodySmall.fontSize, fontWeight: '800' },
  rowTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
});
