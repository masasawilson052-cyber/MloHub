import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  TextInput,
  StyleSheet,
  ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../../context/ThemeContext';
import { useLanguage } from '../../../context/LanguageContext';
import { useToast } from '../../../context/ToastContext';
import { ThemeColors } from '../../../theme/palettes';
import { Spacing } from '../../../theme/spacing';
import { Radii } from '../../../theme/radius';
import { Typography } from '../../../theme/typography';
import { formatTzs } from '../../../utils/formatters';
import { computeOfferExample, OfferExampleKind } from '../../../utils/offerExampleCalc';
import {
  PromotionsRepository,
  RestaurantPromotionRow,
} from '../../../repositories/promotions.repository';
import { RestaurantOfferCard } from './RestaurantOfferCard';

type OfferTemplateId =
  | 'SPEND_X_SAVE_Y'
  | 'FREE_DELIVERY'
  | 'DISH_DEAL'
  | 'FIRST_ORDER_AT_RESTAURANT'
  | 'LUNCH_SPECIAL';

interface RestaurantOffersPanelProps {
  restaurantId: string;
  branches: Array<{ id: string; name: string }>;
  menuItems: Array<{ id: string; name?: string; nameEn?: string; priceTzs?: number; isAvailable?: boolean }>;
}

export const RestaurantOffersPanel: React.FC<RestaurantOffersPanelProps> = ({
  restaurantId,
  branches,
  menuItems,
}) => {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const { showToast } = useToast();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const [offers, setOffers] = useState<RestaurantPromotionRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [template, setTemplate] = useState<OfferTemplateId>('SPEND_X_SAVE_Y');
  const [minSubtotal, setMinSubtotal] = useState('15000');
  const [discountFixed, setDiscountFixed] = useState('2000');
  const [discountPct, setDiscountPct] = useState('20');
  const [budget, setBudget] = useState('');
  const [days, setDays] = useState('7');
  const [selectedBranchIds, setSelectedBranchIds] = useState<string[]>([]);
  const [selectedDishId, setSelectedDishId] = useState<string>(
    menuItems.find((m) => m.isAvailable !== false)?.id || '',
  );

  const loadOffers = useCallback(async () => {
    if (!restaurantId) return;
    setLoading(true);
    try {
      const rows = await PromotionsRepository.listRestaurantPromotions(restaurantId);
      setOffers(rows);
    } catch (err: any) {
      showToast(err?.message || 'Failed to load offers', 'error');
    } finally {
      setLoading(false);
    }
  }, [restaurantId, showToast]);

  useEffect(() => {
    void loadOffers();
  }, [loadOffers]);

  const mappedKind: OfferExampleKind =
    template === 'LUNCH_SPECIAL' ? 'SPEND_X_SAVE_Y' : template;

  const isPercentTemplate = template === 'DISH_DEAL';
  const example = useMemo(
    () =>
      computeOfferExample({
        sampleSubtotalTzs: 15000,
        sampleDeliveryFeeTzs: 2500,
        kind: mappedKind,
        minSubtotalTzs: Number(minSubtotal) || 0,
        discountPercent: isPercentTemplate ? Number(discountPct) || 0 : null,
        discountFixedTzs:
          template === 'FREE_DELIVERY' || isPercentTemplate
            ? null
            : Number(discountFixed) || 0,
      }),
    [mappedKind, template, minSubtotal, discountPct, discountFixed, isPercentTemplate],
  );

  const handleCreate = async () => {
    setSaving(true);
    try {
      const now = new Date();
      const durationDays = Math.max(1, Number(days) || 7);
      const ends = new Date(now.getTime() + durationDays * 86400_000);
      await PromotionsRepository.createRestaurantPromotion({
        restaurantId,
        kind: mappedKind,
        startsAt: now.toISOString(),
        endsAt: ends.toISOString(),
        branchIds: selectedBranchIds.length > 0 ? selectedBranchIds : null,
        minSubtotalTzs: Number(minSubtotal) || 0,
        discountPercent: isPercentTemplate ? Number(discountPct) || 10 : null,
        discountFixedTzs:
          template === 'FREE_DELIVERY' || isPercentTemplate
            ? null
            : Number(discountFixed) || 1000,
        menuItemId: template === 'DISH_DEAL' ? selectedDishId || null : null,
        budgetTzs: budget.trim() ? Number(budget) : null,
        daypartStart: template === 'LUNCH_SPECIAL' ? '11:00:00' : null,
        daypartEnd: template === 'LUNCH_SPECIAL' ? '15:00:00' : null,
      });
      showToast(t('portalOffersSaveBtn'), 'success');
      await loadOffers();
    } catch (err: any) {
      showToast(err?.message || 'Could not create offer', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleStatus = async (id: string, next: 'ACTIVE' | 'PAUSED' | 'ENDED') => {
    try {
      await PromotionsRepository.updateRestaurantPromotionStatus(id, next);
      await loadOffers();
    } catch (err: any) {
      showToast(err?.message || 'Update failed', 'error');
    }
  };

  const templates: Array<{ id: OfferTemplateId; label: string }> = [
    { id: 'SPEND_X_SAVE_Y', label: t('portalOffersTplSpendSave') },
    { id: 'FREE_DELIVERY', label: t('portalOffersTplFreeDelivery') },
    { id: 'DISH_DEAL', label: t('portalOffersTplDishDeal') },
    { id: 'FIRST_ORDER_AT_RESTAURANT', label: t('portalOffersTplFirstOrder') },
    { id: 'LUNCH_SPECIAL', label: t('portalOffersTplLunchSpecial') },
  ];

  const availableDishes = menuItems.filter((m) => m.isAvailable !== false);

  return (
    <ScrollView contentContainerStyle={styles.container} showsVerticalScrollIndicator={false}>
      <Text style={[styles.title, { color: colors.textPrimary }]}>{t('portalOffersTitle')}</Text>
      <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
        {t('portalOffersSubtitle')}
      </Text>

      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <Text style={[styles.cardTitle, { color: colors.textPrimary }]}>
          {t('portalOffersCreateTitle')}
        </Text>

        <View style={styles.tplRow}>
          {templates.map((tpl) => {
            const active = template === tpl.id;
            return (
              <TouchableOpacity
                key={tpl.id}
                onPress={() => setTemplate(tpl.id)}
                style={[
                  styles.chip,
                  {
                    backgroundColor: active ? colors.primary : colors.surfaceMuted,
                    borderColor: active ? colors.primary : colors.border,
                  },
                ]}
              >
                <Text style={[styles.chipText, { color: active ? colors.onPrimary : colors.textPrimary }]}>
                  {tpl.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {template === 'DISH_DEAL' ? (
          <View style={styles.fieldGroup}>
            <Text style={[styles.label, { color: colors.textSecondary }]}>
              {t('portalOffersSelectDish')}
            </Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tplRow}>
              {availableDishes.slice(0, 12).map((d) => {
                const active = selectedDishId === d.id;
                return (
                  <TouchableOpacity
                    key={d.id}
                    onPress={() => setSelectedDishId(d.id)}
                    style={[
                      styles.chip,
                      {
                        backgroundColor: active ? colors.primarySoft : colors.surfaceMuted,
                        borderColor: active ? colors.primary : colors.border,
                      },
                    ]}
                  >
                    <Text style={[styles.chipText, { color: active ? colors.primary : colors.textPrimary }]}>
                      {d.nameEn || d.name || d.id}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
        ) : null}

        <View style={styles.inputsGrid}>
          {template !== 'DISH_DEAL' ? (
            <View style={styles.inputBox}>
              <Text style={[styles.label, { color: colors.textSecondary }]}>
                {t('portalOffersMinOrderLabel')}
              </Text>
              <TextInput
                value={minSubtotal}
                onChangeText={setMinSubtotal}
                keyboardType="numeric"
                style={[styles.input, { color: colors.textPrimary, borderColor: colors.border }]}
              />
            </View>
          ) : null}

          {isPercentTemplate ? (
            <View style={styles.inputBox}>
              <Text style={[styles.label, { color: colors.textSecondary }]}>
                {t('portalOffersDiscountPctLabel')}
              </Text>
              <TextInput
                value={discountPct}
                onChangeText={setDiscountPct}
                keyboardType="numeric"
                style={[styles.input, { color: colors.textPrimary, borderColor: colors.border }]}
              />
            </View>
          ) : template !== 'FREE_DELIVERY' ? (
            <View style={styles.inputBox}>
              <Text style={[styles.label, { color: colors.textSecondary }]}>
                {t('portalOffersDiscountFixedLabel')}
              </Text>
              <TextInput
                value={discountFixed}
                onChangeText={setDiscountFixed}
                keyboardType="numeric"
                style={[styles.input, { color: colors.textPrimary, borderColor: colors.border }]}
              />
            </View>
          ) : null}

          <View style={styles.inputBox}>
            <Text style={[styles.label, { color: colors.textSecondary }]}>
              {t('portalOffersBudgetLabel')}
            </Text>
            <TextInput
              value={budget}
              onChangeText={setBudget}
              keyboardType="numeric"
              placeholder="—"
              placeholderTextColor={colors.textMuted}
              style={[styles.input, { color: colors.textPrimary, borderColor: colors.border }]}
            />
          </View>

          <View style={styles.inputBox}>
            <Text style={[styles.label, { color: colors.textSecondary }]}>
              {t('portalOffersDaysLabel')}
            </Text>
            <TextInput
              value={days}
              onChangeText={setDays}
              keyboardType="numeric"
              style={[styles.input, { color: colors.textPrimary, borderColor: colors.border }]}
            />
          </View>
        </View>

        {branches.length > 1 ? (
          <View style={styles.tplRow}>
            <TouchableOpacity
              onPress={() => setSelectedBranchIds([])}
              style={[
                styles.chip,
                {
                  backgroundColor: selectedBranchIds.length === 0 ? colors.primarySoft : colors.surfaceMuted,
                  borderColor: selectedBranchIds.length === 0 ? colors.primary : colors.border,
                },
              ]}
            >
              <Text style={[styles.chipText, { color: colors.textPrimary }]}>
                {t('portalOffersBranchesAll')}
              </Text>
            </TouchableOpacity>
            {branches.map((b) => {
              const active = selectedBranchIds.includes(b.id);
              return (
                <TouchableOpacity
                  key={b.id}
                  onPress={() =>
                    setSelectedBranchIds((prev) =>
                      prev.includes(b.id) ? prev.filter((x) => x !== b.id) : [...prev, b.id],
                    )
                  }
                  style={[
                    styles.chip,
                    {
                      backgroundColor: active ? colors.primarySoft : colors.surfaceMuted,
                      borderColor: active ? colors.primary : colors.border,
                    },
                  ]}
                >
                  <Text style={[styles.chipText, { color: colors.textPrimary }]}>{b.name}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
        ) : null}

        <View style={[styles.exampleBox, { backgroundColor: colors.primarySoft }]}>
          <Ionicons name="calculator-outline" size={16} color={colors.primary} />
          <Text style={[styles.exampleText, { color: colors.primary }]}>
            {`${t('portalOffersExamplePrefix')} ${formatTzs(example.customerSavesTzs)}; ${t('portalOffersExampleReceive')} ${formatTzs(example.restaurantReceivesBeforeCommissionTzs)} ${t('portalOffersExampleMinusComm')}.`}
          </Text>
        </View>

        <TouchableOpacity
          onPress={handleCreate}
          disabled={saving}
          style={[styles.saveBtn, { backgroundColor: colors.primary }]}
        >
          {saving ? (
            <ActivityIndicator color={colors.onPrimary} />
          ) : (
            <Text style={[styles.saveBtnText, { color: colors.onPrimary }]}>
              {t('portalOffersSaveBtn')}
            </Text>
          )}
        </TouchableOpacity>
      </View>

      {loading ? (
        <ActivityIndicator style={{ marginTop: Spacing.md }} color={colors.primary} />
      ) : offers.length === 0 ? (
        <Text style={[styles.emptyText, { color: colors.textMuted }]}>{t('portalOffersEmpty')}</Text>
      ) : (
        offers.map((o) => (
          <RestaurantOfferCard
            key={o.id}
            offer={o}
            onStatusChange={(id, next) => void handleStatus(id, next)}
          />
        ))
      )}
    </ScrollView>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    container: { padding: Spacing.md, gap: Spacing.md, paddingBottom: Spacing.xxxl },
    title: { ...Typography.H2 },
    subtitle: { ...Typography.bodySmall },
    card: { padding: Spacing.md, borderRadius: Radii.md, borderWidth: 1, gap: Spacing.sm },
    cardTitle: { ...Typography.labelLarge, fontWeight: '700' },
    tplRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.xs },
    chip: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: Radii.full, borderWidth: 1 },
    chipText: { ...Typography.caption, fontWeight: '600' },
    fieldGroup: { gap: 4 },
    inputsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
    inputBox: { minWidth: 140, flex: 1, gap: 4 },
    label: { ...Typography.caption },
    input: {
      ...Typography.bodySmall,
      height: 38,
      borderWidth: 1,
      borderRadius: Radii.sm,
      paddingHorizontal: Spacing.sm,
    },
    exampleBox: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.xs,
      padding: Spacing.sm,
      borderRadius: Radii.sm,
    },
    exampleText: { ...Typography.caption, fontWeight: '700', flex: 1 },
    saveBtn: { height: 42, borderRadius: Radii.sm, alignItems: 'center', justifyContent: 'center' },
    saveBtnText: { ...Typography.labelLarge, fontWeight: '700' },
    emptyText: { ...Typography.bodySmall, textAlign: 'center', marginTop: Spacing.md },
  });
