import { Typography } from '../../../theme/typography';
import { serverNow } from '../../../utils/eatTime';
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
import { translate } from '../../../i18n/translate';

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
      setErrorMsg(e?.message || (translate("restaurant.kitchenSoldOut.failedToLoadMenu", isSw ? 'sw' : 'en')));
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
    if (Number.isFinite(unavailMs) && unavailMs <= serverNow() && (op === 'SOLD_OUT_TEMPORARILY' || op === 'TEMPORARILY_UNAVAILABLE')) {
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
      setErrorMsg(e?.message || (translate("restaurant.kitchenSoldOut.failedToUpdateStatus", isSw ? 'sw' : 'en')));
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
              <Text style={styles.title}>{translate("restaurant.kitchenSoldOut.soldOutToday", isSw ? 'sw' : 'en')}</Text>
            </View>
            <TouchableOpacity accessibilityLabel="Action" onPress={onClose} style={styles.closeBtn} accessibilityRole="button">
              <Ionicons name="close" size={20} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>

          <Text style={styles.subtitle}>
            {translate("restaurant.kitchenSoldOut.toggleDishesSoldOut", isSw ? 'sw' : 'en')}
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
                          ? translate("restaurant.kitchenSoldOut.soldOutToday2", isSw ? 'sw' : 'en')
                          : translate("restaurant.kitchenSoldOut.available", isSw ? 'sw' : 'en')}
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
      fontSize: Typography.heading.fontSize,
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
      fontSize: Typography.bodySmall.fontSize,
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
      fontSize: Typography.caption.fontSize,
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
      fontSize: Typography.bodySmall.fontSize,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    itemStatus: {
      fontSize: Typography.caption.fontSize,
      color: colors.textSecondary,
      marginTop: 2,
    },
  });
