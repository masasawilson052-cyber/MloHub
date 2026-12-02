import React, { useEffect, useMemo, useState } from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  ActivityIndicator,
  Switch,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { MenuItem, BranchMenuItem } from '../../../types/domain';
import { MenuRepository } from '../../../repositories/menus.repository';
import { BranchRepository } from '../../../repositories/branches.repository';
import { useTheme } from '../../../context/ThemeContext';
import { ThemeColors } from '../../../theme/palettes';
import { Spacing } from '../../../theme/spacing';
import { Radii } from '../../../theme/radius';

export interface KitchenSoldOutModalProps {
  visible: boolean;
  branchId?: string | null;
  menuItems: MenuItem[];
  language: 'en' | 'sw';
  onClose: () => void;
  onChanged?: () => Promise<void>;
}

export const KitchenSoldOutModal: React.FC<KitchenSoldOutModalProps> = ({
  visible,
  branchId,
  menuItems,
  language,
  onClose,
  onChanged,
}) => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const isSw = language === 'sw';

  const [overrides, setOverrides] = useState<BranchMenuItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyItemId, setBusyItemId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadOverrides = async () => {
    if (!branchId) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const rows = await MenuRepository.getBranchMenuItems(branchId);
      setOverrides(rows || []);
    } catch (e: any) {
      setErrorMsg(e?.message || (isSw ? 'Imeshindikana kupakia menyu.' : 'Failed to load menu.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (visible && branchId) {
      void loadOverrides();
    }
  }, [visible, branchId]);

  const isItemSoldOutToday = (item: MenuItem): boolean => {
    const ov = overrides.find((o) => o.menuItemId === item.id);
    if (!ov) return item.isAvailable === false;
    const unavailMs = ov.unavailableUntil ? Date.parse(ov.unavailableUntil) : NaN;
    const op = String(ov.operationalStatus || '');
    if (Number.isFinite(unavailMs) && unavailMs <= Date.now() && (op === 'SOLD_OUT_TEMPORARILY' || op === 'TEMPORARILY_UNAVAILABLE')) {
      return item.isAvailable === false;
    }
    return ov.isAvailable === false || ov.stockStatus === 'OUT_OF_STOCK';
  };

  const handleToggle = async (item: MenuItem, markSoldOut: boolean) => {
    if (!branchId) return;
    setBusyItemId(item.id);
    setErrorMsg(null);
    try {
      if (markSoldOut) {
        const nextOpening = await BranchRepository.getNextOpeningTime(branchId);
        await MenuRepository.setItemOperationalAvailability(
          branchId,
          item.id,
          'SOLD_OUT_TEMPORARILY',
          nextOpening,
          'Sold out today (kitchen)'
        );
      } else {
        await MenuRepository.setItemOperationalAvailability(
          branchId,
          item.id,
          'IN_STOCK',
          null,
          null
        );
      }
      await loadOverrides();
      if (onChanged) await onChanged();
    } catch (e: any) {
      setErrorMsg(e?.message || (isSw ? 'Imeshindikana kusasisha hali.' : 'Failed to update status.'));
    } finally {
      setBusyItemId(null);
    }
  };

  const visibleItems = useMemo(() => menuItems.filter((m) => !m.isArchived), [menuItems]);

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <View style={styles.headerLeft}>
              <Ionicons name="ban-outline" size={20} color={colors.danger} />
              <Text style={styles.title}>{isSw ? 'Vimeisha leo' : 'Sold out today'}</Text>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn} accessibilityRole="button">
              <Ionicons name="close" size={20} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>

          <Text style={styles.subtitle}>
            {isSw
              ? 'Washa swichi kwa chakula kilichoisha leo. Kitarudi chenyewe kesho saa ya kufungua.'
              : 'Toggle dishes sold out for today. They come back automatically at next opening.'}
          </Text>

          {errorMsg && (
            <View style={styles.errorBox}>
              <Text style={styles.errorText}>{errorMsg}</Text>
            </View>
          )}

          {loading ? (
            <View style={styles.centerBox}>
              <ActivityIndicator color={colors.primary} />
            </View>
          ) : (
            <ScrollView style={styles.list} contentContainerStyle={styles.listContent}>
              {visibleItems.map((item) => {
                const soldOut = isItemSoldOutToday(item);
                const isBusy = busyItemId === item.id;
                const displayName = isSw && item.nameSw ? item.nameSw : item.nameEn || item.name;
                return (
                  <View key={item.id} style={[styles.row, soldOut && styles.rowSoldOut]}>
                    <View style={styles.rowText}>
                      <Text style={styles.itemName} numberOfLines={1}>
                        {displayName}
                      </Text>
                      <Text style={styles.itemStatus}>
                        {soldOut
                          ? isSw
                            ? 'Imeisha leo'
                            : 'Sold out today'
                          : isSw
                          ? 'Inapatikana'
                          : 'Available'}
                      </Text>
                    </View>
                    {isBusy ? (
                      <ActivityIndicator size="small" color={colors.primary} />
                    ) : (
                      <Switch
                        value={soldOut}
                        onValueChange={(next) => void handleToggle(item, next)}
                        trackColor={{ false: colors.border, true: colors.danger }}
                        accessibilityLabel={`${displayName} sold out today`}
                      />
                    )}
                  </View>
                );
              })}
            </ScrollView>
          )}
        </View>
      </View>
    </Modal>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    backdrop: {
      flex: 1,
      backgroundColor: colors.overlay,
      justifyContent: 'center',
      alignItems: 'center',
      padding: Spacing.md,
    },
    sheet: {
      width: '100%',
      maxWidth: 520,
      maxHeight: '85%',
      backgroundColor: colors.surface,
      borderRadius: Radii.xl,
      borderWidth: 1,
      borderColor: colors.border,
      padding: Spacing.lg,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 6,
    },
    headerLeft: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    title: {
      fontSize: 18,
      fontWeight: '800',
      color: colors.textPrimary,
    },
    closeBtn: {
      width: 32,
      height: 32,
      borderRadius: Radii.full,
      backgroundColor: colors.surfaceInteractive,
      alignItems: 'center',
      justifyContent: 'center',
    },
    subtitle: {
      fontSize: 13,
      color: colors.textSecondary,
      marginBottom: Spacing.md,
      lineHeight: 18,
    },
    errorBox: {
      backgroundColor: colors.dangerSoft,
      borderRadius: Radii.sm,
      padding: Spacing.sm,
      marginBottom: Spacing.sm,
    },
    errorText: {
      fontSize: 12,
      color: colors.danger,
      fontWeight: '600',
    },
    centerBox: {
      paddingVertical: Spacing.xl,
      alignItems: 'center',
    },
    list: { flexGrow: 0 },
    listContent: { gap: Spacing.xs },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      backgroundColor: colors.card,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: Radii.md,
      paddingHorizontal: Spacing.md,
      paddingVertical: Spacing.sm,
      gap: Spacing.sm,
    },
    rowSoldOut: {
      backgroundColor: colors.dangerSoft,
      borderColor: colors.danger,
    },
    rowText: { flex: 1 },
    itemName: {
      fontSize: 14,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    itemStatus: {
      fontSize: 11,
      color: colors.textSecondary,
      marginTop: 2,
    },
  });
