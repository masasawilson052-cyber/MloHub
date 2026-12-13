import React, { useState, useEffect } from 'react';
import { View, Text, Switch, TextInput, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Button } from '../../ui/Button';
import { PortalBranchSummary, PortalWorkspaceRepository } from '../../../repositories/portalWorkspace.repository';
import { getAlertVolume, setAlertVolume, playChime, unlockAlertAudio } from '../../../services/orderAlertAudio';
import { getAutoPrintEnabled, setAutoPrintEnabled } from '../kitchen/KitchenTicketPrinter';
import { SettingsPrinterSubsection } from './SettingsPrinterSubsection';
import { useTheme } from '../../../context/ThemeContext';
import { useThemedStyles } from '../../../hooks/useThemedStyles';
import { useToast } from '../../../context/ToastContext';
import { ThemeColors } from '../../../theme/palettes';
import { Spacing } from '../../../theme/spacing';
import { Radii } from '../../../theme/radius';
import { Typography } from '../../../theme/typography';
import { translate } from '../../../i18n/translate';

const PREP_PRESETS = [10, 15, 20, 30, 45, 60] as const;
const VOLUME_OPTIONS = [
  { label: '30%', value: 0.3 },
  { label: '70%', value: 0.7 },
  { label: '100%', value: 1.0 },
] as const;

export interface SettingsOrderSectionProps {
  branch: PortalBranchSummary | null;
  language: 'en' | 'sw';
  onUpdated?: () => Promise<void> | void;
}

export const SettingsOrderSection: React.FC<SettingsOrderSectionProps> = ({
  branch,
  language,
  onUpdated,
}) => {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const { showToast } = useToast();

  const [usualPrep, setUsualPrep] = useState<number>(branch?.usualPrepMinutes ?? branch?.basePrepMinutes ?? 20);
  const [autoAccept, setAutoAccept] = useState<boolean>(Boolean(branch?.autoAcceptEnabled));
  const [maxTzs, setMaxTzs] = useState<string>(String(branch?.autoAcceptMaxTzs ?? 150000));
  const [maxItems, setMaxItems] = useState<string>(String(branch?.autoAcceptMaxItems ?? 15));
  const [chefCanAccept, setChefCanAccept] = useState<boolean>(branch?.kitchenStaffCanAccept !== false);
  const [volume, setVolume] = useState<number>(() => getAlertVolume());
  const [autoPrint, setAutoPrint] = useState<boolean>(false);
  const [saving, setSaving] = useState(false);
  const [sendingTest, setSendingTest] = useState(false);

  useEffect(() => {
    if (!branch) return;
    setUsualPrep(branch.usualPrepMinutes ?? branch.basePrepMinutes ?? 20);
    setAutoAccept(Boolean(branch.autoAcceptEnabled));
    setMaxTzs(String(branch.autoAcceptMaxTzs ?? 150000));
    setMaxItems(String(branch.autoAcceptMaxItems ?? 15));
    setChefCanAccept(branch.kitchenStaffCanAccept !== false);
  }, [branch?.id, branch?.usualPrepMinutes, branch?.autoAcceptEnabled, branch?.autoAcceptMaxTzs, branch?.autoAcceptMaxItems, branch?.kitchenStaffCanAccept]);

  useEffect(() => {
    void getAutoPrintEnabled().then(setAutoPrint);
  }, []);

  if (!branch) return null;

  const handleSave = async () => {
    setSaving(true);
    try {
      await PortalWorkspaceRepository.updateOrderSettings(branch.id, {
        usualPrepMinutes: usualPrep,
        autoAcceptEnabled: autoAccept,
        autoAcceptMaxTzs: Math.max(10000, parseInt(maxTzs, 10) || 150000),
        autoAcceptMaxItems: Math.max(1, parseInt(maxItems, 10) || 15),
        kitchenStaffCanAccept: chefCanAccept,
      });
      showToast(translate('portal.orderSettings.saved', language), 'success');
      await onUpdated?.();
    } catch (e: any) {
      showToast(e?.message || translate('portal.orders.notSentTryAgain', language), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleSendTestOrder = async () => {
    setSendingTest(true);
    try {
      await PortalWorkspaceRepository.createBranchTestOrder(branch.id);
      showToast(translate('portal.orderSettings.testOrderSent', language), 'success');
      await onUpdated?.();
    } catch (e: any) {
      showToast(e?.message || translate('portal.orders.notSentTryAgain', language), 'error');
    } finally {
      setSendingTest(false);
    }
  };

  return (
    <View style={styles.card}>
      <View style={styles.headerRow}>
        <Ionicons name="options-outline" size={20} color={colors.primary} />
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>{translate('portal.orderSettings.title', language)}</Text>
          <Text style={styles.subtitle}>{translate('portal.orderSettings.subtitle', language)}</Text>
        </View>
      </View>

      {/* Auto-accept toggle + explanation */}
      <View style={styles.switchRow}>
        <View style={{ flex: 1, paddingRight: Spacing.sm }}>
          <Text style={styles.label}>{translate('portal.orderSettings.autoAcceptTitle', language)}</Text>
          <Text style={styles.helper}>{translate('portal.orderSettings.autoAcceptDesc', language)}</Text>
        </View>
        <Switch
          value={autoAccept}
          onValueChange={setAutoAccept}
          trackColor={{ false: colors.border, true: colors.primary }}
        />
      </View>

      {/* Usual prep time chips */}
      <View style={styles.group}>
        <Text style={styles.label}>{translate('portal.orderSettings.usualPrepTitle', language)}</Text>
        <View style={styles.chipsRow}>
          {PREP_PRESETS.map((m) => (
            <TouchableOpacity
              key={m}
              style={[styles.chip, usualPrep === m && styles.chipActive]}
              onPress={() => setUsualPrep(m)}
              accessibilityRole="button"
            >
              <Text style={[styles.chipText, usualPrep === m && styles.chipTextActive]}>
                {`${m} ${translate('common.ui.min', language)}`}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>

      {/* Large-order limit */}
      <View style={styles.group}>
        <Text style={styles.label}>{translate('portal.orderSettings.largeOrderLimitTitle', language)}</Text>
        <View style={styles.twoCol}>
          <View style={{ flex: 1 }}>
            <Text style={styles.helper}>{translate('portal.orderSettings.maxTzsLabel', language)}</Text>
            <TextInput
              style={styles.input}
              value={maxTzs}
              onChangeText={setMaxTzs}
              keyboardType="numeric"
            />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.helper}>{translate('portal.orderSettings.maxItemsLabel', language)}</Text>
            <TextInput
              style={styles.input}
              value={maxItems}
              onChangeText={setMaxItems}
              keyboardType="numeric"
            />
          </View>
        </View>
      </View>

      {/* Kitchen staff can accept */}
      <View style={styles.switchRow}>
        <Text style={[styles.label, { flex: 1 }]}>
          {translate('portal.orderSettings.kitchenStaffCanAccept', language)}
        </Text>
        <Switch
          value={chefCanAccept}
          onValueChange={setChefCanAccept}
          trackColor={{ false: colors.border, true: colors.primary }}
        />
      </View>

      {/* Alert volume & test chime */}
      <View style={styles.group}>
        <Text style={styles.label}>{translate('portal.orderSettings.alertVolume', language)}</Text>
        <View style={styles.chipsRow}>
          {VOLUME_OPTIONS.map((opt) => (
            <TouchableOpacity
              key={opt.label}
              style={[styles.chip, Math.abs(volume - opt.value) < 0.05 && styles.chipActive]}
              onPress={() => {
                setVolume(opt.value);
                setAlertVolume(opt.value);
              }}
              accessibilityRole="button"
            >
              <Text style={[styles.chipText, Math.abs(volume - opt.value) < 0.05 && styles.chipTextActive]}>
                {opt.label}
              </Text>
            </TouchableOpacity>
          ))}
          <TouchableOpacity
            style={styles.chip}
            onPress={() => {
              void unlockAlertAudio().then(() => playChime('auto-accept'));
            }}
            accessibilityRole="button"
            accessibilityLabel={translate('portal.orderSettings.testChime', language)}
          >
            <Text style={styles.chipText}>{translate('portal.orderSettings.testChime', language)}</Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Auto-print */}
      <View style={styles.switchRow}>
        <Text style={[styles.label, { flex: 1 }]}>
          {translate('portal.orderSettings.autoPrint', language)}
        </Text>
        <Switch
          value={autoPrint}
          onValueChange={(next) => {
            setAutoPrint(next);
            void setAutoPrintEnabled(next);
          }}
          trackColor={{ false: colors.border, true: colors.primary }}
        />
      </View>

      <SettingsPrinterSubsection branch={branch} language={language} onUpdated={onUpdated} />

      <View style={styles.actionsRow}>
        <Button
          title={translate('portal.orderSettings.saveBtn', language)}
          onPress={() => void handleSave()}
          loading={saving}
          variant="primary"
          size="md"
          style={{ flex: 1 }}
        />
        <Button
          title={translate('portal.orderSettings.sendTestOrder', language)}
          onPress={() => void handleSendTestOrder()}
          loading={sendingTest}
          variant="outline"
          size="md"
        />
      </View>
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    card: {
      backgroundColor: colors.card,
      borderRadius: Radii.lg,
      padding: Spacing.lg,
      borderWidth: 1,
      borderColor: colors.border,
      gap: Spacing.md,
      marginBottom: Spacing.md,
    },
    headerRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
    title: { ...Typography.heading, color: colors.textPrimary, fontWeight: '700' },
    subtitle: { ...Typography.caption, color: colors.textSecondary, marginTop: 2 },
    switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.sm },
    group: { gap: Spacing.xs },
    label: { ...Typography.label, color: colors.textPrimary, fontWeight: '700' },
    helper: { ...Typography.caption, color: colors.textSecondary, lineHeight: 17 },
    chipsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.xs },
    chip: {
      paddingHorizontal: Spacing.sm,
      paddingVertical: 8,
      borderRadius: Radii.full,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surfaceInteractive,
      minHeight: 36,
      justifyContent: 'center',
    },
    chipActive: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
    chipText: { ...Typography.caption, color: colors.textPrimary, fontWeight: '700' },
    chipTextActive: { color: colors.primary },
    twoCol: { flexDirection: 'row', gap: Spacing.sm },
    input: {
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: Radii.md,
      paddingHorizontal: Spacing.sm,
      paddingVertical: Spacing.xs,
      color: colors.textPrimary,
      backgroundColor: colors.appBackground,
      marginTop: 4,
      ...Typography.bodySmall,
    },
    actionsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm, marginTop: Spacing.xs },
  });
