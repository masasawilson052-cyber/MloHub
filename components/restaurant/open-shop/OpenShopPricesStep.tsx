import React, { useMemo, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../../context/ThemeContext';
import { ThemeColors } from '../../../theme/palettes';
import { Spacing, Radii } from '../../../constants/theme';
import { isLargePriceChange } from '../../../hooks/useOpenShopChecklist';

export interface OpenShopDishRow {
  id: string;
  name: string;
  currentPriceTzs: number;
  isSoldOutToday: boolean;
  dailyLimit: number | null;
}

interface LargeChangeEntry {
  id: string;
  name: string;
  oldPrice: number;
  newPrice: number;
}

interface OpenShopPricesStepProps {
  dishes: OpenShopDishRow[];
  language: 'en' | 'sw';
  isSaving: boolean;
  errorMessage?: string | null;
  onConfirmPrices: (changedPrices: { menuItemId: string; priceTzs: number }[]) => Promise<void>;
}

export const OpenShopPricesStep: React.FC<OpenShopPricesStepProps> = ({
  dishes,
  language,
  isSaving,
  errorMessage,
  onConfirmPrices,
}) => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const [draftPrices, setDraftPrices] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {};
    for (const d of dishes) {
      init[d.id] = String(d.currentPriceTzs);
    }
    return init;
  });
  const [validationError, setValidationError] = useState<string | null>(null);
  const [pendingLargeChanges, setPendingLargeChanges] = useState<LargeChangeEntry[] | null>(null);
  const [pendingPayload, setPendingPayload] = useState<{ menuItemId: string; priceTzs: number }[] | null>(null);

  const handlePriceTextChange = (dishId: string, text: string) => {
    const cleaned = text.replace(/[^0-9]/g, '');
    setDraftPrices((prev) => ({ ...prev, [dishId]: cleaned }));
    if (validationError) setValidationError(null);
  };

  const handleSubmit = async () => {
    const changed: { menuItemId: string; priceTzs: number }[] = [];
    const largeChanges: LargeChangeEntry[] = [];

    for (const dish of dishes) {
      const raw = (draftPrices[dish.id] ?? String(dish.currentPriceTzs)).trim();
      const parsed = Number.parseInt(raw, 10);
      if (!Number.isFinite(parsed) || parsed <= 0) {
        setValidationError(
          language === 'sw'
            ? `Weka bei halali kwa "${dish.name}".`
            : `Enter a valid price for "${dish.name}".`
        );
        return;
      }
      if (parsed !== dish.currentPriceTzs) {
        changed.push({ menuItemId: dish.id, priceTzs: parsed });
        if (isLargePriceChange(dish.currentPriceTzs, parsed)) {
          largeChanges.push({
            id: dish.id,
            name: dish.name,
            oldPrice: dish.currentPriceTzs,
            newPrice: parsed,
          });
        }
      }
    }

    if (largeChanges.length > 0) {
      setPendingLargeChanges(largeChanges);
      setPendingPayload(changed);
      return;
    }

    await onConfirmPrices(changed);
  };

  const handleConfirmLargeChanges = async () => {
    const payload = pendingPayload || [];
    setPendingLargeChanges(null);
    setPendingPayload(null);
    await onConfirmPrices(payload);
  };

  return (
    <View style={styles.container}>
      <Text style={styles.hint}>
        {language === 'sw'
          ? 'Kagua bei za menyu ya leo. Gusa bei yoyote ili kuirekebisha haraka kabla ya kufungua duka.'
          : 'Review today’s menu prices. Tap any price to adjust inline before opening.'}
      </Text>

      {pendingLargeChanges && (
        <View style={styles.confirmBox}>
          <View style={styles.confirmHeader}>
            <Ionicons name="warning" size={20} color={colors.warning} />
            <Text style={styles.confirmTitle}>
              {language === 'sw' ? 'Una uhakika na mabadiliko haya makubwa?' : 'Confirm large price change'}
            </Text>
          </View>
          {pendingLargeChanges.map((entry) => (
            <Text key={entry.id} style={styles.confirmLine}>
              {language === 'sw'
                ? `Una uhakika? ${entry.name}: ${entry.oldPrice.toLocaleString()} -> ${entry.newPrice.toLocaleString()} TZS`
                : `Are you sure? ${entry.name}: ${entry.oldPrice.toLocaleString()} -> ${entry.newPrice.toLocaleString()} TZS`}
            </Text>
          ))}
          <View style={styles.confirmActions}>
            <TouchableOpacity
              style={styles.secondaryBtn}
              onPress={() => {
                setPendingLargeChanges(null);
                setPendingPayload(null);
              }}
              disabled={isSaving}
            >
              <Text style={styles.secondaryBtnText}>
                {language === 'sw' ? 'Rudi urekebishe' : 'Go back'}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.primarySmallBtn}
              onPress={() => {
                void handleConfirmLargeChanges();
              }}
              disabled={isSaving}
            >
              <Text style={styles.primarySmallBtnText}>
                {language === 'sw' ? 'Ndiyo, hifadhi' : 'Yes, save'}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {(validationError || errorMessage) && (
        <View style={styles.errorBox}>
          <Text style={styles.errorText}>{validationError || errorMessage}</Text>
        </View>
      )}

      <ScrollView style={styles.list} contentContainerStyle={styles.listContent}>
        {dishes.map((dish) => {
          const val = draftPrices[dish.id] ?? String(dish.currentPriceTzs);
          const parsed = Number.parseInt(val, 10);
          const isEdited = Number.isFinite(parsed) && parsed !== dish.currentPriceTzs;

          return (
            <View key={dish.id} style={[styles.row, isEdited && styles.rowEdited]}>
              <View style={styles.rowInfo}>
                <Text style={styles.dishName} numberOfLines={1}>
                  {dish.name}
                </Text>
                {isEdited && (
                  <Text style={styles.editedNote}>
                    {language === 'sw'
                      ? `Awali: TZS ${dish.currentPriceTzs.toLocaleString()}`
                      : `Was: TZS ${dish.currentPriceTzs.toLocaleString()}`}
                  </Text>
                )}
              </View>
              <View style={styles.priceInputWrap}>
                <Text style={styles.currency}>TZS</Text>
                <TextInput
                  style={styles.priceInput}
                  value={val}
                  onChangeText={(t) => handlePriceTextChange(dish.id, t)}
                  keyboardType="number-pad"
                  editable={!isSaving}
                  accessibilityLabel={`${dish.name} price in TZS`}
                />
              </View>
            </View>
          );
        })}
      </ScrollView>

      <TouchableOpacity
        style={[styles.primaryBtn, isSaving && styles.btnDisabled]}
        onPress={() => {
          void handleSubmit();
        }}
        disabled={isSaving}
        accessibilityRole="button"
      >
        {isSaving ? (
          <ActivityIndicator color={colors.onPrimary} />
        ) : (
          <>
            <Ionicons name="checkmark-circle" size={20} color={colors.onPrimary} />
            <Text style={styles.primaryBtnText}>
              {language === 'sw' ? 'Bei ni sahihi' : 'Prices are correct'}
            </Text>
          </>
        )}
      </TouchableOpacity>
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    container: { flex: 1 },
    hint: {
      fontSize: 13,
      color: colors.textSecondary,
      marginBottom: Spacing.sm,
      lineHeight: 19,
    },
    confirmBox: {
      backgroundColor: colors.warningSoft,
      borderWidth: 1,
      borderColor: colors.warning,
      borderRadius: Radii.md,
      padding: Spacing.md,
      marginBottom: Spacing.sm,
      gap: 6,
    },
    confirmHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    confirmTitle: {
      fontSize: 14,
      fontWeight: '700',
      color: colors.warning,
      flex: 1,
    },
    confirmLine: {
      fontSize: 13,
      fontWeight: '600',
      color: colors.textPrimary,
    },
    confirmActions: {
      flexDirection: 'row',
      justifyContent: 'flex-end',
      gap: Spacing.sm,
      marginTop: 6,
    },
    secondaryBtn: {
      paddingHorizontal: 14,
      paddingVertical: 8,
      borderRadius: Radii.sm,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.card,
    },
    secondaryBtnText: {
      fontSize: 13,
      fontWeight: '600',
      color: colors.textPrimary,
    },
    primarySmallBtn: {
      paddingHorizontal: 14,
      paddingVertical: 8,
      borderRadius: Radii.sm,
      backgroundColor: colors.primary,
    },
    primarySmallBtnText: {
      fontSize: 13,
      fontWeight: '700',
      color: colors.onPrimary,
    },
    errorBox: {
      backgroundColor: colors.dangerSoft,
      borderRadius: Radii.sm,
      padding: Spacing.sm,
      marginBottom: Spacing.sm,
    },
    errorText: {
      fontSize: 13,
      color: colors.danger,
      fontWeight: '600',
    },
    list: { flex: 1 },
    listContent: { gap: Spacing.xs, paddingBottom: Spacing.md },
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
    rowEdited: {
      borderColor: colors.primary,
      backgroundColor: colors.primarySoft,
    },
    rowInfo: { flex: 1 },
    dishName: {
      fontSize: 14,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    editedNote: {
      fontSize: 11,
      color: colors.textSecondary,
      marginTop: 2,
    },
    priceInputWrap: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.inputBackground,
      borderWidth: 1,
      borderColor: colors.inputBorder,
      borderRadius: Radii.sm,
      paddingHorizontal: 8,
      minWidth: 112,
    },
    currency: {
      fontSize: 11,
      fontWeight: '700',
      color: colors.textMuted,
      marginRight: 4,
    },
    priceInput: {
      flex: 1,
      fontSize: 15,
      fontWeight: '700',
      color: colors.textPrimary,
      paddingVertical: 6,
      textAlign: 'right',
    },
    primaryBtn: {
      marginTop: Spacing.md,
      backgroundColor: colors.primary,
      borderRadius: Radii.md,
      paddingVertical: 14,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
    },
    btnDisabled: { opacity: 0.6 },
    primaryBtnText: {
      fontSize: 16,
      fontWeight: '800',
      color: colors.onPrimary,
    },
  });
