import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useTheme } from '../../../context/ThemeContext';
import { useLanguage } from '../../../context/LanguageContext';
import { useToast } from '../../../context/ToastContext';
import { translate } from '../../../i18n/translate';
import { supabase } from '../../../lib/supabase';
import { Typography } from '../../../theme/typography';
import { Spacing } from '../../../theme/spacing';
import { Radii } from '../../../theme/radius';

interface AppVersionRow {
  variant: string;
  platform: string;
  min_supported_version: string;
  latest_version: string;
  store_url: string;
  message_en: string;
  message_sw: string;
}

export const AppVersionsPanel: React.FC = () => {
  const { colors } = useTheme();
  const { language } = useLanguage();
  const { showToast } = useToast();
  const [rows, setRows] = useState<AppVersionRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingKey, setSavingKey] = useState<string | null>(null);

  const loadRows = useCallback(async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase.rpc('admin_list_app_versions_secure');
      if (!error && Array.isArray(data)) {
        setRows(data as AppVersionRow[]);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadRows();
  }, [loadRows]);

  const updateField = (idx: number, field: keyof AppVersionRow, val: string) => {
    setRows((prev) => prev.map((r, i) => (i === idx ? { ...r, [field]: val } : r)));
  };

  const saveRow = async (row: AppVersionRow) => {
    const key = `${row.variant}:${row.platform}`;
    setSavingKey(key);
    try {
      const { error } = await supabase.rpc('admin_upsert_app_version_secure', {
        p_variant: row.variant,
        p_platform: row.platform,
        p_min_supported_version: row.min_supported_version,
        p_latest_version: row.latest_version,
        p_store_url: row.store_url,
        p_message_en: row.message_en,
        p_message_sw: row.message_sw,
      });
      if (error) {
        showToast(error.message || 'Failed to save version policy', 'error');
      } else {
        showToast(`Saved ${key}`, 'success');
      }
    } finally {
      setSavingKey(null);
    }
  };

  if (loading) {
    return <ActivityIndicator size="small" color={colors.primary} />;
  }

  return (
    <View style={styles.list}>
      {rows.map((row, idx) => {
        const key = `${row.variant}:${row.platform}`;
        return (
          <View key={key} style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Text style={[styles.cardTitle, { color: colors.textPrimary }]}>{key.toUpperCase()}</Text>
            <View style={styles.rowPair}>
              <View style={styles.half}>
                <Text style={[styles.label, { color: colors.textSecondary }]}>
                  {translate('admin.versions.minSupported', language)}
                </Text>
                <TextInput
                  value={row.min_supported_version}
                  onChangeText={(v) => updateField(idx, 'min_supported_version', v)}
                  style={[styles.input, { color: colors.textPrimary, borderColor: colors.border }]}
                />
              </View>
              <View style={styles.half}>
                <Text style={[styles.label, { color: colors.textSecondary }]}>
                  {translate('admin.versions.latestVersion', language)}
                </Text>
                <TextInput
                  value={row.latest_version}
                  onChangeText={(v) => updateField(idx, 'latest_version', v)}
                  style={[styles.input, { color: colors.textPrimary, borderColor: colors.border }]}
                />
              </View>
            </View>
            <Text style={[styles.label, { color: colors.textSecondary }]}>
              {translate('admin.versions.storeUrl', language)}
            </Text>
            <TextInput
              value={row.store_url}
              onChangeText={(v) => updateField(idx, 'store_url', v)}
              style={[styles.input, { color: colors.textPrimary, borderColor: colors.border }]}
            />
            <Text style={[styles.label, { color: colors.textSecondary }]}>
              {translate('admin.versions.messageEn', language)}
            </Text>
            <TextInput
              value={row.message_en}
              onChangeText={(v) => updateField(idx, 'message_en', v)}
              style={[styles.input, { color: colors.textPrimary, borderColor: colors.border }]}
            />
            <Text style={[styles.label, { color: colors.textSecondary }]}>
              {translate('admin.versions.messageSw', language)}
            </Text>
            <TextInput
              value={row.message_sw}
              onChangeText={(v) => updateField(idx, 'message_sw', v)}
              style={[styles.input, { color: colors.textPrimary, borderColor: colors.border }]}
            />
            <TouchableOpacity
              disabled={savingKey === key}
              style={[styles.saveBtn, { backgroundColor: colors.primary }]}
              onPress={() => void saveRow(row)}
            >
              <Text style={[styles.saveText, { color: colors.onPrimary }]}>
                {savingKey === key ? translate('admin.versions.saving', language) : translate('admin.versions.save', language)}
              </Text>
            </TouchableOpacity>
          </View>
        );
      })}
    </View>
  );
};

const styles = StyleSheet.create({
  list: { gap: Spacing.md },
  card: { borderWidth: 1, borderRadius: Radii.lg, padding: Spacing.md, gap: Spacing.sm },
  cardTitle: { fontSize: Typography.body.fontSize, fontWeight: '800' },
  rowPair: { flexDirection: 'row', gap: Spacing.sm },
  half: { flex: 1, gap: 4 },
  label: { fontSize: Typography.caption.fontSize, fontWeight: '700' },
  input: { borderWidth: 1, borderRadius: Radii.sm, paddingHorizontal: 10, paddingVertical: 8, fontSize: Typography.bodySmall.fontSize },
  saveBtn: { marginTop: 4, borderRadius: Radii.sm, paddingVertical: 10, alignItems: 'center' },
  saveText: { fontSize: Typography.bodySmall.fontSize, fontWeight: '800' },
});
