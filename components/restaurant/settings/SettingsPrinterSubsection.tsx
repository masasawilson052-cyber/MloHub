import React, { useState, useEffect } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Button } from '../../ui/Button';
import { PortalBranchSummary, PortalWorkspaceRepository } from '../../../repositories/portalWorkspace.repository';
import { printKitchenTicketUnified, isWebBluetoothSupported } from '../../../utils/webBluetoothPrinter';
import { useTheme } from '../../../context/ThemeContext';
import { useThemedStyles } from '../../../hooks/useThemedStyles';
import { useToast } from '../../../context/ToastContext';
import { ThemeColors } from '../../../theme/palettes';
import { Spacing } from '../../../theme/spacing';
import { Radii } from '../../../theme/radius';
import { Typography } from '../../../theme/typography';
import { translate } from '../../../i18n/translate';
import { formatTimeOnly } from '../../../utils/format';

interface Props {
  branch: PortalBranchSummary;
  language: 'en' | 'sw';
  onUpdated?: () => Promise<void> | void;
}

export const SettingsPrinterSubsection: React.FC<Props> = ({ branch, language, onUpdated }) => {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const { showToast } = useToast();

  const [printerMode, setPrinterMode] = useState<'BROWSER' | 'BLE'>(
    branch.printerMode === 'BLE' ? 'BLE' : 'BROWSER'
  );
  const [paperWidth, setPaperWidth] = useState<58 | 80>(branch.ticketPaperWidthMm === 58 ? 58 : 80);
  const [ticketLang, setTicketLang] = useState<'en' | 'sw'>(branch.ticketLanguage === 'en' ? 'en' : 'sw');
  const [saving, setSaving] = useState(false);
  const [printingTest, setPrintingTest] = useState(false);

  useEffect(() => {
    setPrinterMode(branch.printerMode === 'BLE' ? 'BLE' : 'BROWSER');
    setPaperWidth(branch.ticketPaperWidthMm === 58 ? 58 : 80);
    setTicketLang(branch.ticketLanguage === 'en' ? 'en' : 'sw');
  }, [branch.id, branch.printerMode, branch.ticketPaperWidthMm, branch.ticketLanguage]);

  const handleSavePrinter = async (next: {
    printerMode?: 'BROWSER' | 'BLE';
    paperWidth?: 58 | 80;
    ticketLang?: 'en' | 'sw';
  }) => {
    const mode = next.printerMode ?? printerMode;
    const width = next.paperWidth ?? paperWidth;
    const lang = next.ticketLang ?? ticketLang;
    setPrinterMode(mode);
    setPaperWidth(width);
    setTicketLang(lang);
    setSaving(true);
    try {
      await PortalWorkspaceRepository.updatePrinterSettings(branch.id, {
        printerMode: mode,
        paperWidthMm: width,
        ticketLanguage: lang,
      });
      showToast(translate('portal.printer.saved', language), 'success');
      await onUpdated?.();
    } catch (e: any) {
      showToast(e?.message || translate('portal.orders.notSentTryAgain', language), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleTestPrint = async () => {
    setPrintingTest(true);
    try {
      await printKitchenTicketUnified(
        {
          orderNumber: 'TEST-001',
          restaurantName: branch.name || 'MloHub Kitchen',
          branchName: branch.name,
          fulfillmentType: 'Delivery',
          createdAtLabel: formatTimeOnly(new Date()),
          readyByLabel: '+20 min',
          deliveryArea: branch.ward || branch.district || 'Dar es Salaam',
          specialInstructions: ticketLang === 'sw' ? 'Pilipili pembeni' : 'Chili on the side',
          printCount: 1,
          items: [
            { name: 'Pilau Nyama', quantity: 2, modifiers: ['Kachumbari'] },
            { name: 'Chipsi Mayai', quantity: 1, notes: 'Well done' },
          ],
        },
        {
          paperWidthMm: paperWidth,
          language: ticketLang,
          printerMode,
        }
      );
      showToast(translate('portal.printer.testPrintSent', language), 'success');
    } catch (e: any) {
      showToast(e?.message || translate('portal.orders.notSentTryAgain', language), 'error');
    } finally {
      setPrintingTest(false);
    }
  };

  return (
    <View style={styles.section}>
      <View style={styles.headerRow}>
        <Ionicons name="print-outline" size={18} color={colors.primary} />
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>{translate('portal.printer.title', language)}</Text>
          <Text style={styles.helper}>{translate('portal.printer.subtitle', language)}</Text>
        </View>
      </View>

      <View style={styles.group}>
        <Text style={styles.label}>{translate('portal.printer.modeLabel', language)}</Text>
        <View style={styles.chipsRow}>
          <TouchableOpacity
            style={[styles.chip, printerMode === 'BROWSER' && styles.chipActive]}
            onPress={() => void handleSavePrinter({ printerMode: 'BROWSER' })}
            disabled={saving}
            accessibilityRole="button"
          >
            <Text style={[styles.chipText, printerMode === 'BROWSER' && styles.chipTextActive]}>
              {translate('portal.printer.modeBrowser', language)}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.chip, printerMode === 'BLE' && styles.chipActive]}
            onPress={() => void handleSavePrinter({ printerMode: 'BLE' })}
            disabled={saving}
            accessibilityRole="button"
          >
            <Text style={[styles.chipText, printerMode === 'BLE' && styles.chipTextActive]}>
              {translate('portal.printer.modeBluetooth', language)}
            </Text>
          </TouchableOpacity>
        </View>
        {(printerMode === 'BLE' || !isWebBluetoothSupported()) && (
          <Text style={styles.note}>{translate('portal.printer.classicBtNote', language)}</Text>
        )}
      </View>

      <View style={styles.twoCol}>
        <View style={styles.group}>
          <Text style={styles.label}>{translate('portal.printer.paperWidthLabel', language)}</Text>
          <View style={styles.chipsRow}>
            {([58, 80] as const).map((w) => (
              <TouchableOpacity
                key={w}
                style={[styles.chip, paperWidth === w && styles.chipActive]}
                onPress={() => void handleSavePrinter({ paperWidth: w })}
                disabled={saving}
                accessibilityRole="button"
              >
                <Text style={[styles.chipText, paperWidth === w && styles.chipTextActive]}>
                  {translate(w === 58 ? 'portal.printer.width58' : 'portal.printer.width80', language)}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        <View style={styles.group}>
          <Text style={styles.label}>{translate('portal.printer.ticketLangLabel', language)}</Text>
          <View style={styles.chipsRow}>
            {(['sw', 'en'] as const).map((l) => (
              <TouchableOpacity
                key={l}
                style={[styles.chip, ticketLang === l && styles.chipActive]}
                onPress={() => void handleSavePrinter({ ticketLang: l })}
                disabled={saving}
                accessibilityRole="button"
              >
                <Text style={[styles.chipText, ticketLang === l && styles.chipTextActive]}>
                  {l.toUpperCase()}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
      </View>

      <Button
        title={translate('portal.printer.testPrint', language)}
        onPress={() => void handleTestPrint()}
        loading={printingTest}
        variant="outline"
        size="md"
      />
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    section: {
      borderTopWidth: 1,
      borderTopColor: colors.divider,
      paddingTop: Spacing.md,
      marginTop: Spacing.xs,
      gap: Spacing.sm,
    },
    headerRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
    title: { ...Typography.label, color: colors.textPrimary, fontWeight: '800' },
    label: { ...Typography.caption, color: colors.textPrimary, fontWeight: '700' },
    helper: { ...Typography.caption, color: colors.textSecondary, lineHeight: 16 },
    note: {
      ...Typography.caption,
      color: colors.warning,
      backgroundColor: colors.warningSoft,
      padding: Spacing.xs,
      borderRadius: Radii.sm,
      lineHeight: 16,
    },
    group: { gap: Spacing.xs, flex: 1 },
    twoCol: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.md },
    chipsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.xs },
    chip: {
      paddingHorizontal: Spacing.sm,
      paddingVertical: 6,
      borderRadius: Radii.full,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surfaceInteractive,
      minHeight: 34,
      justifyContent: 'center',
    },
    chipActive: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
    chipText: { ...Typography.caption, color: colors.textPrimary, fontWeight: '700' },
    chipTextActive: { color: colors.primary },
  });
