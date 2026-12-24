import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Linking,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { ThemeColors } from '../../theme/palettes';
import { BrandTokens, DarkTokens } from '../../theme/tokens';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Typography } from '../../theme/typography';
import { formatMoney } from '../../utils/format';
import { MenuRepository } from '../../repositories/menus.repository';
import { MenuModifierGroup } from '../../types/domain';
import { CartItemInput } from '../../services/cart/cartCore';
import { BottomSheet, Icon } from '../ui';
import { MeasuredRect, measureViewRect } from '../../utils/dishMeasure';
import { DishOptionGroup } from './DishOptionGroup';
import { DishSheetFooter } from './DishSheetFooter';
import {
  buildDishModifierPayload,
  buildInitialDishSelections,
  computeDishUnitAndTotal,
  DishAvailabilityBlock,
  DishSelectionMap,
  resolveDishSheetFooterAction,
  validateDishSelection,
} from './dishSelection';

export interface DishSheetMenuItem {
  id: string;
  name: string;
  nameSw?: string;
  description?: string;
  descriptionSw?: string;
  price: number;
  imageUrl?: string;
  restaurantId: string;
  restaurantName: string;
  restaurantPhone?: string;
  branchId?: string;
  branchName?: string;
  notes?: string;
  cartLineId?: string;
  availabilityBlock?: DishAvailabilityBlock;
}

export interface DishSheetProps {
  visible: boolean;
  onClose: () => void;
  menuItem: DishSheetMenuItem | null;
  initialModifierGroups?: MenuModifierGroup[];
  initialSelectedOptionIds?: DishSelectionMap;
  initialQuantity?: number;
  isEditing?: boolean;
  onConfirm: (
    _item: CartItemInput & { quantity: number; cartLineId?: string },
    _motion?: { sourceRect?: MeasuredRect | null; imageUrl?: string }
  ) => void | Promise<unknown>;
}

export const DishSheet: React.FC<DishSheetProps> = ({
  visible,
  onClose,
  menuItem,
  initialModifierGroups,
  initialSelectedOptionIds,
  initialQuantity = 1,
  isEditing = false,
  onConfirm,
}) => {
  const { colors, isDark } = useTheme();
  const { t, language } = useLanguage();
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);

  const [groups, setGroups] = useState<MenuModifierGroup[]>([]);
  const [loadingGroups, setLoadingGroups] = useState(false);
  const [selectedByGroup, setSelectedByGroup] = useState<DishSelectionMap>({});
  const [quantity, setQuantity] = useState(1);
  const [notes, setNotes] = useState('');
  const [showAllergyInfo, setShowAllergyInfo] = useState(false);
  const [highlightedGroupId, setHighlightedGroupId] = useState<string | null>(null);
  const scrollRef = useRef<ScrollView>(null);
  const groupYRef = useRef<Record<string, number>>({});
  const heroRef = useRef<View>(null);

  useEffect(() => {
    if (!visible || !menuItem) return;
    setQuantity(Math.max(1, Math.min(20, initialQuantity || 1)));
    setNotes((menuItem.notes || '').slice(0, 120));
    setShowAllergyInfo(false);
    setHighlightedGroupId(null);

    if (initialModifierGroups) {
      setGroups(initialModifierGroups);
      setSelectedByGroup(buildInitialDishSelections(initialModifierGroups, initialSelectedOptionIds));
      setLoadingGroups(false);
      return;
    }

    let active = true;
    setLoadingGroups(true);
    MenuRepository.getModifiersForItem(menuItem.id)
      .then((fetched) => {
        if (!active) return;
        const list = Array.isArray(fetched) ? fetched : [];
        setGroups(list);
        setSelectedByGroup(buildInitialDishSelections(list, initialSelectedOptionIds));
      })
      .catch(() => {
        if (active) {
          setGroups([]);
          setSelectedByGroup({});
        }
      })
      .finally(() => {
        if (active) setLoadingGroups(false);
      });

    return () => {
      active = false;
    };
  }, [visible, menuItem, initialModifierGroups, initialSelectedOptionIds, initialQuantity]);

  if (!menuItem) return null;

  const isSw = language === 'sw';
  const displayName = isSw && menuItem.nameSw ? menuItem.nameSw : menuItem.name;
  const displayDesc = isSw && menuItem.descriptionSw ? menuItem.descriptionSw : menuItem.description;
  const pricing = computeDishUnitAndTotal(menuItem.price, groups, selectedByGroup, quantity);
  const validation = validateDishSelection(groups, selectedByGroup);
  const footerAction = resolveDishSheetFooterAction({
    availabilityBlock: menuItem.availabilityBlock ?? null,
    validation,
    isEditing,
    totalPriceTzs: pricing.totalPriceTzs,
    formatMoneyFn: formatMoney,
    t,
  });

  const handleAllergiesPress = () => {
    if (menuItem.restaurantPhone && menuItem.restaurantPhone.trim().length > 0) {
      Linking.openURL(`tel:${menuItem.restaurantPhone.trim()}`).catch(() => setShowAllergyInfo(true));
      return;
    }
    setShowAllergyInfo((prev) => !prev);
  };

  const handlePressAction = async () => {
    if (footerAction.disabled) return;
    if (footerAction.isMissingRequired && validation.firstMissingGroupId) {
      setHighlightedGroupId(validation.firstMissingGroupId);
      const y = groupYRef.current[validation.firstMissingGroupId] ?? 0;
      scrollRef.current?.scrollTo({ y: Math.max(0, y - 16), animated: true });
      return;
    }

    const { selectedModifiers, rpcModifiersPayload } = buildDishModifierPayload(groups, selectedByGroup);
    const sourceRect = await measureViewRect(heroRef);

    await onConfirm(
      {
        dishId: menuItem.id,
        cartLineId: menuItem.cartLineId,
        dishName: menuItem.name,
        dishNameSwahili: menuItem.nameSw,
        restaurantId: menuItem.restaurantId,
        restaurantName: menuItem.restaurantName,
        branchId: menuItem.branchId,
        branchName: menuItem.branchName,
        priceTzs: pricing.unitPriceTzs,
        basePriceTzs: Math.round(menuItem.price),
        quantity,
        imageUrl: menuItem.imageUrl,
        notes: notes.trim() || undefined,
        selectedModifiers: selectedModifiers.length > 0 ? selectedModifiers : undefined,
        rpcModifiersPayload: rpcModifiersPayload.length > 0 ? rpcModifiersPayload : undefined,
      },
      { sourceRect, imageUrl: menuItem.imageUrl }
    );
  };

  const footerNode = (
    <DishSheetFooter
      quantity={quantity}
      onChangeQuantity={setQuantity}
      actionLabel={footerAction.label}
      disabled={footerAction.disabled}
      isMissingRequired={footerAction.isMissingRequired}
      onPressAction={() => void handlePressAction()}
    />
  );

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      snapPoints={[0.88]}
      maxHeightRatio={0.88}
      showHandle={false}
      footer={footerNode}
    >
      <ScrollView ref={scrollRef} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        <View ref={heroRef} style={styles.heroWrap}>
          {menuItem.imageUrl ? (
            <Image source={{ uri: menuItem.imageUrl }} style={styles.heroImg} resizeMode="cover" />
          ) : (
            <View style={styles.heroFallback}>
              <Text style={styles.heroInitial}>{displayName.slice(0, 1).toUpperCase()}</Text>
            </View>
          )}
          <TouchableOpacity
            style={styles.closeBtn}
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel={t('commonClose')}
          >
            <Icon name="close" size={18} color={colors.textPrimary} />
          </TouchableOpacity>
        </View>

        <View style={styles.body}>
          <Text style={styles.dishName}>{displayName}</Text>
          <Text style={styles.dishPrice}>{formatMoney(menuItem.price)}</Text>
          {displayDesc ? <Text style={styles.dishDesc}>{displayDesc}</Text> : null}

          <TouchableOpacity style={styles.allergyRow} onPress={handleAllergiesPress} accessibilityRole="button">
            <Icon name="info" size={15} color={colors.textSecondary} />
            <Text style={styles.allergyText}>{t('dishAllergiesAsk')}</Text>
          </TouchableOpacity>

          {showAllergyInfo ? (
            <View style={styles.allergyBox}>
              <Text style={styles.allergyBoxTitle}>{t('dishAllergiesInfoTitle')}</Text>
              <Text style={styles.allergyBoxBody}>{t('dishAllergiesInfoBody')}</Text>
            </View>
          ) : null}

          {loadingGroups ? (
            <View style={styles.loaderWrap}>
              <ActivityIndicator color={colors.primary} />
            </View>
          ) : (
            groups.map((group) => (
              <DishOptionGroup
                key={group.id}
                group={group}
                basePriceTzs={menuItem.price}
                selectedIds={selectedByGroup[group.id] || []}
                highlighted={highlightedGroupId === group.id}
                onChange={(groupId, nextIds) => {
                  if (highlightedGroupId === groupId && nextIds.length > 0) {
                    setHighlightedGroupId(null);
                  }
                  setSelectedByGroup((prev) => ({ ...prev, [groupId]: nextIds }));
                }}
                onLayoutY={(groupId, y) => {
                  groupYRef.current[groupId] = y;
                }}
              />
            ))
          )}

          <View style={styles.noteWrap}>
            <Text style={styles.noteLabel}>{t('dishNoteLabel')}</Text>
            <TextInput
              style={styles.noteInput}
              value={notes}
              onChangeText={(txt) => setNotes(txt.slice(0, 120))}
              placeholder={t('dishNotePlaceholder')}
              placeholderTextColor={colors.inputPlaceholder}
              maxLength={120}
              multiline
              accessibilityLabel={t('dishNoteLabel')}
            />
          </View>
        </View>
      </ScrollView>
    </BottomSheet>
  );
};

const createStyles = (colors: ThemeColors, isDark: boolean) =>
  StyleSheet.create({
    heroWrap: {
      width: '100%',
      aspectRatio: 16 / 10,
      borderTopLeftRadius: 20,
      borderTopRightRadius: 20,
      overflow: 'hidden',
      position: 'relative',
      backgroundColor: isDark ? DarkTokens.orangeTint : BrandTokens.orangeTint,
    },
    heroImg: { width: '100%', height: '100%' },
    heroFallback: { flex: 1, alignItems: 'center', justifyContent: 'center' },
    heroInitial: { ...Typography.display, color: colors.primary },
    closeBtn: {
      position: 'absolute',
      top: Spacing.sm,
      right: Spacing.sm,
      width: 36,
      height: 36,
      borderRadius: 18,
      backgroundColor: colors.card,
      alignItems: 'center',
      justifyContent: 'center',
    },
    body: { paddingTop: Spacing.md, paddingBottom: Spacing.lg },
    dishName: { ...Typography.title, fontWeight: '800', color: colors.textPrimary },
    dishPrice: { ...Typography.heading3, fontWeight: '700', color: colors.primary, marginTop: 4, fontVariant: ['tabular-nums'] },
    dishDesc: { ...Typography.body, color: colors.textSecondary, marginTop: Spacing.xs },
    allergyRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: Spacing.sm, paddingVertical: 4 },
    allergyText: { ...Typography.bodySmall, color: colors.textSecondary },
    allergyBox: {
      marginTop: Spacing.xs,
      padding: Spacing.sm,
      borderRadius: Radii.md,
      backgroundColor: colors.surfaceMuted,
    },
    allergyBoxTitle: { ...Typography.bodySemiBold, color: colors.textPrimary },
    allergyBoxBody: { ...Typography.bodySmall, color: colors.textSecondary, marginTop: 2 },
    loaderWrap: { paddingVertical: Spacing.lg, alignItems: 'center' },
    noteWrap: { marginTop: Spacing.lg },
    noteLabel: { ...Typography.labelLarge, color: colors.textPrimary, marginBottom: Spacing.xs },
    noteInput: {
      ...Typography.body,
      color: colors.textPrimary,
      backgroundColor: colors.inputBackground,
      borderWidth: 1,
      borderColor: colors.inputBorder,
      borderRadius: Radii.md,
      padding: Spacing.sm,
      minHeight: 72,
      textAlignVertical: 'top',
    },
  });
