import { Typography } from '../../../theme/typography';
import React, { useEffect, useMemo, useState } from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  useWindowDimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../../context/ThemeContext';
import { serverNow } from '../../../utils/eatTime';
import { ThemeColors } from '../../../theme/palettes';
import { Spacing, Radii, Shadows } from '../../../constants/theme';
import { BranchMenuItem, MenuItem } from '../../../types/domain';
import { BranchRepository } from '../../../repositories/branches.repository';
import { MenuRepository } from '../../../repositories/menus.repository';
import { OpenShopPricesStep, OpenShopDishRow } from './OpenShopPricesStep';
import { OpenShopSoldOutStep } from './OpenShopSoldOutStep';
import { OpenShopPortionsStep } from './OpenShopPortionsStep';
import { translate } from '../../../i18n/translate';

export interface OpenShopChecklistModalProps {
  visible: boolean;
  initialStep?: 1 | 2 | 3;
  branchId: string;
  branchName?: string;
  menuItems: MenuItem[];
  branchOverrides?: BranchMenuItem[];
  language: 'en' | 'sw';
  onCompleted: () => Promise<void>;
  onDismiss: () => void;
  onDataUpdated: () => Promise<void>;
}

export const OpenShopChecklistModal: React.FC<OpenShopChecklistModalProps> = ({
  visible,
  initialStep = 1,
  branchId,
  branchName,
  menuItems,
  branchOverrides: propBranchOverrides,
  language,
  onCompleted,
  onDismiss,
  onDataUpdated,
}) => {
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const isWide = width >= 720;
  const styles = useMemo(() => createStyles(colors, isWide), [colors, isWide]);

  const [step, setStep] = useState<1 | 2 | 3>(initialStep);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [loadedOverrides, setLoadedOverrides] = useState<BranchMenuItem[]>(propBranchOverrides || []);
  const [staffDailyLimits, setStaffDailyLimits] = useState<Record<string, number | null>>({});
  const [soldOutIds, setSoldOutIds] = useState<Set<string>>(new Set());
  const [initialSoldOutIds, setInitialSoldOutIds] = useState<Set<string>>(new Set());

  const branchOverrides = propBranchOverrides ?? loadedOverrides;

  useEffect(() => {
    if (!visible || !branchId) return;
    let active = true;
    const overridesPromise = propBranchOverrides
      ? Promise.resolve(propBranchOverrides)
      : MenuRepository.getBranchMenuItems(branchId).catch(() => []);
    const limitsPromise = MenuRepository.getTodayItemAvailability(branchId).catch(() => []);

    Promise.all([overridesPromise, limitsPromise]).then(([rows, staffAvail]) => {
      if (!active) return;
      if (!propBranchOverrides) {
        setLoadedOverrides(rows || []);
      }
      const limitsMap: Record<string, number | null> = {};
      for (const entry of staffAvail || []) {
        limitsMap[entry.menuItemId] = entry.dailyLimit ?? null;
      }
      setStaffDailyLimits(limitsMap);
    });
    return () => {
      active = false;
    };
  }, [visible, branchId, propBranchOverrides]);

  const dishes: OpenShopDishRow[] = useMemo(() => {
    const nowMs = serverNow();
    const overrideMap = new Map<string, BranchMenuItem>();
    for (const o of branchOverrides) {
      overrideMap.set(o.menuItemId, o);
    }

    return menuItems
      .filter((m) => !m.isArchived)
      .map((m) => {
        const ov = overrideMap.get(m.id);
        const currentPriceTzs =
          ov && ov.price > 0 ? ov.price : m.priceTzs || m.basePrice || 0;
        const unavailMs = ov?.unavailableUntil ? Date.parse(ov.unavailableUntil) : NaN;
        const opStatus = String(ov?.operationalStatus || '');
        const isExpiredTemp =
          Number.isFinite(unavailMs) &&
          unavailMs <= nowMs &&
          (opStatus === 'SOLD_OUT_TEMPORARILY' || opStatus === 'TEMPORARILY_UNAVAILABLE');
        const isTempSoldOut =
          Number.isFinite(unavailMs) && unavailMs > nowMs && ov?.isAvailable === false;
        const isSoldOutToday =
          isTempSoldOut ||
          (!isExpiredTemp &&
            (m.isAvailable === false ||
              (ov != null && (ov.isAvailable === false || ov.stockStatus === 'OUT_OF_STOCK'))));

        return {
          id: m.id,
          name: language === 'sw' && m.nameSw ? m.nameSw : m.nameEn || m.name,
          currentPriceTzs,
          isSoldOutToday,
          dailyLimit: staffDailyLimits[m.id] ?? ov?.dailyLimit ?? null,
        };
      });
  }, [menuItems, branchOverrides, staffDailyLimits, language]);

  useEffect(() => {
    if (!visible) return;
    setStep(initialStep);
    setErrorMessage(null);
  }, [visible, initialStep, branchId]);

  useEffect(() => {
    if (!visible) return;
    const initialSet = new Set<string>(dishes.filter((d) => d.isSoldOutToday).map((d) => d.id));
    setSoldOutIds(new Set(initialSet));
    setInitialSoldOutIds(new Set(initialSet));
  }, [visible, branchId, branchOverrides.length]);

  const handleConfirmPrices = async (
    changedPrices: { menuItemId: string; priceTzs: number }[]
  ) => {
    setIsSaving(true);
    setErrorMessage(null);
    try {
      for (const entry of changedPrices) {
        await MenuRepository.updateBranchItemPriceSecure(
          branchId,
          entry.menuItemId,
          entry.priceTzs
        );
      }
      await BranchRepository.confirmBranchPrices(branchId);
      await onDataUpdated();
      setStep(2);
    } catch (e: any) {
      setErrorMessage(e?.message || (translate("restaurant.openShopChecklist.failedToSavePrices", language)));
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggleSoldOut = (dishId: string) => {
    setSoldOutIds((prev) => {
      const next = new Set(prev);
      if (next.has(dishId)) next.delete(dishId);
      else next.add(dishId);
      return next;
    });
  };

  const handleContinueSoldOut = async () => {
    setIsSaving(true);
    setErrorMessage(null);
    try {
      const toMarkSoldOut = Array.from(soldOutIds).filter((id) => !initialSoldOutIds.has(id));
      const toRestore = Array.from(initialSoldOutIds).filter((id) => !soldOutIds.has(id));

      if (toMarkSoldOut.length > 0) {
        const nextOpening = await BranchRepository.getNextOpeningTime(branchId);
        await MenuRepository.bulkSetItemsOperationalAvailability(
          branchId,
          toMarkSoldOut,
          'SOLD_OUT_TEMPORARILY',
          nextOpening,
          'Sold out today (open-shop checklist)'
        );
      }

      if (toRestore.length > 0) {
        await MenuRepository.bulkSetItemsOperationalAvailability(
          branchId,
          toRestore,
          'IN_STOCK',
          null,
          null
        );
      }

      if (toMarkSoldOut.length > 0 || toRestore.length > 0) {
        await onDataUpdated();
      }
      setStep(3);
    } catch (e: any) {
      setErrorMessage(
        e?.message || (translate("restaurant.openShopChecklist.failedToUpdateSold", language))
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleOpenShop = async (
    limits: { menuItemId: string; dailyLimit: number | null }[]
  ) => {
    setIsSaving(true);
    setErrorMessage(null);
    try {
      if (limits.length > 0) {
        await MenuRepository.setBranchItemsDailyLimits(branchId, limits);
        await onDataUpdated();
      }
      await onCompleted();
    } catch (e: any) {
      setErrorMessage(
        e?.message || (translate("restaurant.openShopChecklist.failedToSaveDaily", language))
      );
    } finally {
      setIsSaving(false);
    }
  };

  const stepTitles: Record<1 | 2 | 3, string> = {
    1: translate("restaurant.openShopChecklist.todaySPrices", language),
    2: translate("restaurant.kitchenSoldOut.soldOutToday", language),
    3: translate("restaurant.openShopChecklist.portionsToday", language),
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onDismiss}>
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <View style={styles.header}>
            <View style={styles.headerLeft}>
              <Text style={styles.kicker}>
                {translate("restaurant.openShopChecklist.openShopChecklistStep", language, { v0: step })}
                {branchName ? ` • ${branchName}` : ''}
              </Text>
              <Text style={styles.title}>{stepTitles[step]}</Text>
            </View>
            <TouchableOpacity
              style={styles.closeBtn}
              onPress={onDismiss}
              disabled={isSaving}
              accessibilityLabel={translate("restaurant.openShopChecklist.closeForNow", language)}
            >
              <Ionicons name="close" size={20} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>

          <View style={styles.progressTrack}>
            {[1, 2, 3].map((idx) => (
              <View
                key={idx}
                style={[styles.progressSegment, idx <= step && styles.progressSegmentActive]}
              />
            ))}
          </View>

          <View style={styles.body}>
            {step === 1 && (
              <OpenShopPricesStep
                dishes={dishes}
                language={language}
                isSaving={isSaving}
                errorMessage={errorMessage}
                onConfirmPrices={handleConfirmPrices}
              />
            )}
            {step === 2 && (
              <OpenShopSoldOutStep
                dishes={dishes}
                soldOutIds={soldOutIds}
                language={language}
                isSaving={isSaving}
                errorMessage={errorMessage}
                onToggleSoldOut={handleToggleSoldOut}
                onBack={() => {
                  setErrorMessage(null);
                  setStep(1);
                }}
                onContinue={handleContinueSoldOut}
              />
            )}
            {step === 3 && (
              <OpenShopPortionsStep
                dishes={dishes}
                soldOutIds={soldOutIds}
                language={language}
                isSaving={isSaving}
                errorMessage={errorMessage}
                onBack={() => {
                  setErrorMessage(null);
                  setStep(2);
                }}
                onOpenShop={handleOpenShop}
              />
            )}
          </View>
        </View>
      </View>
    </Modal>
  );
};

const createStyles = (colors: ThemeColors, isWide: boolean) =>
  StyleSheet.create({
    backdrop: {
      flex: 1,
      backgroundColor: colors.overlay,
      justifyContent: 'center',
      alignItems: 'center',
      padding: isWide ? Spacing.xl : Spacing.md,
    },
    card: {
      width: '100%',
      maxWidth: 640,
      height: isWide ? '84%' : '90%',
      maxHeight: 740,
      backgroundColor: colors.surface,
      borderRadius: Radii.xl,
      borderWidth: 1,
      borderColor: colors.border,
      padding: Spacing.lg,
      ...Shadows.lg,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      justifyContent: 'space-between',
      gap: Spacing.sm,
      marginBottom: Spacing.sm,
    },
    headerLeft: { flex: 1 },
    kicker: {
      fontSize: Typography.caption.fontSize,
      fontWeight: '700',
      color: colors.primary,
      textTransform: 'uppercase',
      letterSpacing: 0.4,
    },
    title: {
      fontSize: Typography.title.fontSize,
      fontWeight: '800',
      color: colors.textPrimary,
      marginTop: 2,
    },
    closeBtn: {
      width: 34,
      height: 34,
      borderRadius: Radii.full,
      backgroundColor: colors.surfaceInteractive,
      alignItems: 'center',
      justifyContent: 'center',
    },
    progressTrack: {
      flexDirection: 'row',
      gap: 6,
      marginBottom: Spacing.md,
    },
    progressSegment: {
      flex: 1,
      height: 5,
      borderRadius: Radii.full,
      backgroundColor: colors.border,
    },
    progressSegmentActive: {
      backgroundColor: colors.primary,
    },
    body: {
      flex: 1,
    },
  });
