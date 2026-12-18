import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  Switch,
} from 'react-native';
import { supabase, isSupabaseConfigured } from '../../lib/supabase';
import { useTheme } from '../../context/ThemeContext';
import { useToast } from '../../context/ToastContext';
import { useLanguage } from '../../context/LanguageContext';
import { pickLocalized } from '../../i18n/translate';
import { Typography } from '../../theme/typography';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';

interface FeatureFlagRow {
  key: string;
  description: string | null;
  enabled: boolean;
  rollout_percent: number;
  paused_at: string | null;
  paused_reason: string | null;
}

export const AdminFeatureFlagsPanel: React.FC = () => {
  const { colors } = useTheme();
  const { showToast } = useToast();
  const { language } = useLanguage();
  const [flags, setFlags] = useState<FeatureFlagRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [newKey, setNewKey] = useState('');
  const [rolloutEdits, setRolloutEdits] = useState<Record<string, string>>({});

  const loadFlags = useCallback(async () => {
    if (!isSupabaseConfigured()) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const { data, error } = await supabase.rpc('admin_list_feature_flags_secure');
      if (error) throw error;
      const rows = Array.isArray(data) ? (data as FeatureFlagRow[]) : [];
      setFlags(rows);
      const edits: Record<string, string> = {};
      for (const r of rows) edits[r.key] = String(r.rollout_percent);
      setRolloutEdits(edits);
    } catch (e: any) {
      showToast({ message: e?.message || 'Failed to load feature flags', type: 'error' });
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    void loadFlags();
  }, [loadFlags]);

  const saveFlag = async (
    key: string,
    enabled: boolean,
    rolloutPercent: number,
    unpause = false
  ) => {
    setSavingKey(key);
    try {
      const { error } = await supabase.rpc('admin_set_feature_flag_secure', {
        p_key: key,
        p_enabled: enabled,
        p_rollout_percent: Math.max(0, Math.min(100, Math.round(rolloutPercent))),
        p_unpause: unpause,
        p_reason: unpause ? 'Admin unpaused flag' : 'Admin updated rollout',
      });
      if (error) throw error;
      showToast({
        message: pickLocalized(language, 'Feature flag saved', 'Bendera imehifadhiwa'),
        type: 'success',
      });
      await loadFlags();
    } catch (e: any) {
      showToast({ message: e?.message || 'Failed to save flag', type: 'error' });
    } finally {
      setSavingKey(null);
    }
  };

  if (loading) {
    return <ActivityIndicator color={colors.primary} style={{ marginVertical: 24 }} />;
  }

  return (
    <View style={styles.wrap}>
      <Text style={[styles.heading, { color: colors.textPrimary }]}>
        {pickLocalized(language, 'Guarded Feature Flags', 'Bendera za Vipengele')}
      </Text>

      <View style={[styles.createRow, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <TextInput
          value={newKey}
          onChangeText={setNewKey}
          placeholder="new_flag_key"
          placeholderTextColor={colors.textMuted}
          style={[styles.input, { color: colors.textPrimary, borderColor: colors.border }]}
        />
        <TouchableOpacity
          style={[styles.btn, { backgroundColor: colors.primary }]}
          disabled={!newKey.trim() || savingKey === newKey.trim()}
          onPress={() => {
            const k = newKey.trim();
            if (!k) return;
            setNewKey('');
            void saveFlag(k, false, 0);
          }}
        >
          <Text style={[styles.btnText, { color: colors.onPrimary }]}>
            {pickLocalized(language, 'Add Flag', 'Ongeza')}
          </Text>
        </TouchableOpacity>
      </View>

      {flags.map((f) => {
        const pct = Number(rolloutEdits[f.key] ?? f.rollout_percent);
        return (
          <View key={f.key} style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={styles.row}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.flagKey, { color: colors.textPrimary }]}>{f.key}</Text>
                {f.paused_at ? (
                  <Text style={[styles.pausedText, { color: colors.danger }]}>
                    {`PAUSED: ${f.paused_reason || f.paused_at}`}
                  </Text>
                ) : null}
              </View>
              <Switch
                value={f.enabled}
                disabled={savingKey === f.key}
                onValueChange={(val) => void saveFlag(f.key, val, f.rollout_percent)}
              />
            </View>

            <View style={styles.row}>
              <Text style={[styles.label, { color: colors.textSecondary }]}>
                {pickLocalized(language, 'Rollout %', 'Asilimia %')}
              </Text>
              <TextInput
                value={rolloutEdits[f.key] ?? String(f.rollout_percent)}
                onChangeText={(txt) => setRolloutEdits((prev) => ({ ...prev, [f.key]: txt }))}
                keyboardType="numeric"
                style={[styles.pctInput, { color: colors.textPrimary, borderColor: colors.border }]}
              />
              <TouchableOpacity
                style={[styles.btn, { backgroundColor: colors.primary }]}
                disabled={savingKey === f.key}
                onPress={() => void saveFlag(f.key, f.enabled, Number.isFinite(pct) ? pct : f.rollout_percent)}
              >
                <Text style={[styles.btnText, { color: colors.onPrimary }]}>
                  {pickLocalized(language, 'Save', 'Hifadhi')}
                </Text>
              </TouchableOpacity>
              {f.paused_at ? (
                <TouchableOpacity
                  style={[styles.btn, { backgroundColor: colors.warning }]}
                  disabled={savingKey === f.key}
                  onPress={() => void saveFlag(f.key, f.enabled, f.rollout_percent, true)}
                >
                  <Text style={[styles.btnText, { color: colors.onPrimary }]}>
                    {pickLocalized(language, 'Unpause', 'Endelea')}
                  </Text>
                </TouchableOpacity>
              ) : null}
            </View>
          </View>
        );
      })}
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: { gap: Spacing.md },
  heading: { ...Typography.title },
  createRow: {
    flexDirection: 'row',
    gap: Spacing.sm,
    padding: Spacing.sm,
    borderRadius: Radii.md,
    borderWidth: 1,
    alignItems: 'center',
  },
  card: {
    padding: Spacing.md,
    borderRadius: Radii.md,
    borderWidth: 1,
    gap: Spacing.sm,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  flagKey: { ...Typography.label, fontWeight: '800' },
  pausedText: { ...Typography.caption, marginTop: 2 },
  label: { ...Typography.caption },
  input: {
    flex: 1,
    borderWidth: 1,
    borderRadius: Radii.sm,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 6,
    ...Typography.bodySmall,
  },
  pctInput: {
    width: 64,
    borderWidth: 1,
    borderRadius: Radii.sm,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 6,
    textAlign: 'center',
    ...Typography.bodySmall,
  },
  btn: {
    paddingHorizontal: Spacing.md,
    paddingVertical: 8,
    borderRadius: Radii.sm,
  },
  btnText: { ...Typography.caption, fontWeight: '700' },
});
