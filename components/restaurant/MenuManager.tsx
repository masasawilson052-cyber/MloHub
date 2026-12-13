import { useThemedStyles } from '../../hooks/useThemedStyles';
import { pickLocalized } from '../../i18n/translate';
import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  TextInput,
  Image,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors } from '../../theme/colors';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Shadows } from '../../theme/shadows';
import { Typography } from '../../theme/typography';
import { formatTzs } from '../../utils/formatters';
import { MenuItem, MenuCategory } from '../../types/domain';
import { Button } from '../ui/Button';
import { ConfirmSheet } from '../ui/ConfirmSheet';
import { FreshnessBadge } from '../ui/FreshnessBadge';
import { EmptyState } from '../ui/EmptyState';
import { useToast } from '../../context/ToastContext';
import { useLanguage } from '../../context/LanguageContext';

import { useTheme } from '../../context/ThemeContext';
import { ThemeColors, lightColors } from '../../theme/palettes';
import { createStyles } from './menu/menuManagerStyles';
import { translate } from '../../i18n/translate';

export interface MenuManagerProps {
  items: MenuItem[];
  categories: MenuCategory[];
  onAddNewDish: () => void;
  onEditDish: (item: MenuItem) => void;
  onArchiveDish: (itemId: string) => Promise<void>;
  onToggleAvailability: (itemId: string, isAvailable: boolean) => Promise<void>;
  onBulkSetAvailability: (itemIds: string[], isAvailable: boolean) => Promise<void>;
  onVerifyFullMenu: () => Promise<void>;
  onVerifySingleDish: (itemId: string) => Promise<void>;
  onOpenCategoriesManager: () => void;
  availabilityOnly?: boolean;
  language?: 'en' | 'sw';
}

export const MenuManager: React.FC<MenuManagerProps> = ({
  items,
  categories,
  onAddNewDish,
  onEditDish,
  onArchiveDish,
  onToggleAvailability,
  onBulkSetAvailability,
  onVerifyFullMenu,
  onVerifySingleDish,
  onOpenCategoriesManager,
  availabilityOnly = false,
  language = 'en',
}) => {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const { showToast } = useToast();
  const { t } = useLanguage();
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedItemIds, setSelectedItemIds] = useState<string[]>([]);
  const [isVerifyingFull, setIsVerifyingFull] = useState(false);
  const [pendingArchiveDish, setPendingArchiveDish] = useState<MenuItem | null>(null);

  const filteredItems = items.filter((item) => {
    if (selectedCategory !== 'ALL' && item.categoryId !== selectedCategory) {
      return false;
    }
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const matchName = item.name.toLowerCase().includes(q) || (item.nameSw && item.nameSw.toLowerCase().includes(q));
      const matchDesc = item.description && item.description.toLowerCase().includes(q);
      if (!matchName && !matchDesc) return false;
    }
    return true;
  });

  const toggleSelectItem = (id: string) => {
    setSelectedItemIds((prev) =>
      prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id]
    );
  };

  const handleSelectAll = () => {
    if (selectedItemIds.length === filteredItems.length) {
      setSelectedItemIds([]);
    } else {
      setSelectedItemIds(filteredItems.map((i) => i.id));
    }
  };

  const handleBulkAvailability = async (isAvailable: boolean) => {
    if (selectedItemIds.length === 0) return;
    try {
      await onBulkSetAvailability(selectedItemIds, isAvailable);
      setSelectedItemIds([]);
      showToast({
        message: isAvailable ? t('portalDishAvailable') : t('portalDishSoldOut'),
        type: 'success',
      });
    } catch (err: any) {
      showToast({ message: err?.message || t('portalErrorTitle'), type: 'error' });
    }
  };

  const handleFullMenuVerify = async () => {
    try {
      setIsVerifyingFull(true);
      await onVerifyFullMenu();
      showToast({ message: t('portalMenuVerified'), type: 'success' });
    } catch (err: any) {
      showToast({ message: err?.message || t('portalErrorTitle'), type: 'error' });
    } finally {
      setIsVerifyingFull(false);
    }
  };

  return (
    <View style={styles.container}>
      {/* Top Operating Control Bar */}
      <View style={styles.topControlBar}>
        <View style={styles.searchBox}>
          <Ionicons name="search-outline" size={18} color={colors.textMuted} />
          <TextInput
            style={styles.searchInput}
            placeholder={translate("restaurant.menuManager.searchDishesByName", language)}
            value={searchQuery}
            onChangeText={setSearchQuery}
          />
          {searchQuery ? (
            <TouchableOpacity accessibilityLabel="Action" onPress={() => setSearchQuery('')}>
              <Ionicons name="close-circle" size={16} color={colors.textMuted} />
            </TouchableOpacity>
          ) : null}
        </View>

        {!availabilityOnly ? (
          <View style={styles.topActionsRow}>
            <TouchableOpacity
              style={styles.categoriesBtn}
              onPress={onOpenCategoriesManager}
              accessibilityRole="button"
            >
              <Ionicons name="folder-outline" size={16} color={colors.textPrimary} />
              <Text style={styles.categoriesBtnText}>
                {translate("restaurant.menuManager.categories", language)}
              </Text>
            </TouchableOpacity>

            <Button
              title={isVerifyingFull ? 'Verifying...' : 'Verify Menu Freshness '}
              onPress={handleFullMenuVerify}
              loading={isVerifyingFull}
              variant="outline"
              size="sm"
              style={styles.verifyMenuBtn}
            />

            <Button
              title="+ Add New Dish"
              onPress={onAddNewDish}
              variant="primary"
              size="sm"
            />
          </View>
        ) : (
          <View style={{ paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10, backgroundColor: colors.primarySoft, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Ionicons name="information-circle-outline" size={18} color={colors.primary} />
            <Text style={{ flex: 1, fontSize: Typography.caption.fontSize, color: colors.textPrimary, fontWeight: '600' }}>
              {translate('portal.chef.availabilityOnlyNotice', language)}
            </Text>
          </View>
        )}
      </View>

      {/* Category Filter Chips */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.catChipsContainer}
      >
        <TouchableOpacity
          style={[styles.catFilterChip, selectedCategory === 'ALL' && styles.catFilterChipActive]}
          onPress={() => setSelectedCategory('ALL')}
        >
          <Text style={[styles.catFilterText, selectedCategory === 'ALL' && styles.catFilterTextActive]}>{translate("ui.lit.k029")}{items.length})
          </Text>
        </TouchableOpacity>

        {categories.map((cat) => {
          const count = items.filter((i) => i.categoryId === cat.id).length;
          const isActive = selectedCategory === cat.id;

          return (
            <TouchableOpacity
              key={cat.id}
              style={[styles.catFilterChip, isActive && styles.catFilterChipActive]}
              onPress={() => setSelectedCategory(cat.id)}
            >
              <Text style={[styles.catFilterText, isActive && styles.catFilterTextActive]}>
                {pickLocalized(language, cat.nameEn, cat.nameSw || cat.nameEn)} ({count})
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      {/* Bulk Action Bar (Visible when items selected) */}
      {selectedItemIds.length > 0 && (
        <View style={styles.bulkActionBar}>
          <View style={styles.bulkInfo}>
            <Text style={styles.bulkCountText}>
              {selectedItemIds.length}{' '}{translate("ui.lit.k329")}</Text>
            <TouchableOpacity onPress={handleSelectAll}>
              <Text style={styles.bulkSelectAllText}>
                {selectedItemIds.length === filteredItems.length ? 'Deselect All' : 'Select All'}
              </Text>
            </TouchableOpacity>
          </View>

          <View style={styles.bulkButtonsRow}>
            <TouchableOpacity
              style={[styles.bulkBtn, { backgroundColor: colors.successSoft }]}
              onPress={() => handleBulkAvailability(true)}
            >
              <Text style={[styles.bulkBtnText, { color: colors.success }]}>{translate("ui.lit.k171")}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.bulkBtn, { backgroundColor: colors.dangerSoft }]}
              onPress={() => handleBulkAvailability(false)}
            >
              <Text style={[styles.bulkBtnText, { color: colors.danger }]}>{translate("ui.lit.k173")}</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {/* Dishes List */}
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.dishesList}
      >
        {filteredItems.length === 0 ? (
          <EmptyState
            title="No Menu Items Found"
            message="Add your restaurant's popular dishes so customers can discover them nearby."
            icon="restaurant-outline"
            actionTitle="+ Add First Dish"
            onAction={onAddNewDish}
          />
        ) : (
          filteredItems.map((dish) => {
            const isSelected = selectedItemIds.includes(dish.id);
            const categoryObj = categories.find((c) => c.id === dish.categoryId);
            const isFresh = (Date.now() - new Date(dish.updatedAt || dish.createdAt).getTime()) <= 7 * 24 * 60 * 60 * 1000;

            return (
              <View key={dish.id} style={[styles.dishCard, !dish.isAvailable && styles.dishCardSoldOut]}>
                <View style={styles.dishCardMain}>
                  {/* Select Checkbox */}
                  <TouchableOpacity
                    style={[styles.checkbox, isSelected && styles.checkboxActive]}
                    onPress={() => toggleSelectItem(dish.id)}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  >
                    {isSelected && <Ionicons name="checkmark" size={14} color={colors.white} />}
                  </TouchableOpacity>

                  {/* Dish Info */}
                  <View style={styles.dishDetails}>
                    <View style={styles.dishTitleRow}>
                      <Text style={styles.dishName}>{dish.nameEn || dish.name}</Text>
                      {dish.nameSw && dish.nameSw !== dish.nameEn && (
                        <Text style={styles.dishNameSw}>({dish.nameSw})</Text>
                      )}
                    </View>

                    <View style={styles.metaPillsRow}>
                      <View style={styles.catPill}>
                        <Text style={styles.catPillText}>
                          {categoryObj?.nameEn || 'Special'}
                        </Text>
                      </View>
                      <FreshnessBadge tier={isFresh ? 'FRESH' : 'AGING'} />
                      <Text style={styles.prepTimeText}> {dish.preparationMinutes}{translate("ui.lit.k335")}</Text>
                    </View>
                  </View>

                  {/* Price & Availability Actions */}
                  <View style={styles.priceActionCol}>
                    <Text style={styles.priceText}>{formatTzs(dish.basePrice || dish.priceTzs)}</Text>

                    {/* Quick Availability Toggle */}
                    <TouchableOpacity
                      style={[styles.availPill, dish.isAvailable ? styles.availOn : styles.availOff]}
                      onPress={() => onToggleAvailability(dish.id, !dish.isAvailable)}
                      activeOpacity={0.8}
                    >
                      <Text style={[styles.availText, dish.isAvailable ? styles.availTextOn : styles.availTextOff]}>
                        {dish.isAvailable ? 'Available ' : 'Sold Out '}
                      </Text>
                    </TouchableOpacity>
                  </View>
                </View>

                {/* Bottom Actions Row (hidden in Chef availability-only mode) */}
                {!availabilityOnly && (
                  <View style={styles.dishCardBottom}>
                    <TouchableOpacity
                      style={styles.verifyDishBtn}
                      onPress={() => onVerifySingleDish(dish.id)}
                      activeOpacity={0.8}
                    >
                      <Ionicons name="shield-checkmark-outline" size={14} color={colors.primary} />
                      <Text style={styles.verifyDishBtnText}>{translate("ui.lit.k313")}</Text>
                    </TouchableOpacity>

                    <View style={styles.rightCardActions}>
                      <TouchableOpacity
                        style={styles.editBtn}
                        onPress={() => onEditDish(dish)}
                        activeOpacity={0.8}
                      >
                        <Ionicons name="pencil-outline" size={15} color={colors.textSecondary} />
                        <Text style={styles.editBtnText}>{translate("ui.lit.k099")}</Text>
                      </TouchableOpacity>

                      <TouchableOpacity accessibilityLabel="Action"
                        style={styles.archiveBtn}
                        onPress={() => setPendingArchiveDish(dish)}
                        activeOpacity={0.8}
                      >
                        <Ionicons name="trash-outline" size={15} color={colors.error} />
                      </TouchableOpacity>
                    </View>
                  </View>
                )}
              </View>
            );
          })
        )}
      </ScrollView>

      <ConfirmSheet
        visible={Boolean(pendingArchiveDish)}
        title={t('portalMenuArchiveTitle')}
        message={t('portalMenuArchiveMsg')}
        confirmLabel={t('portalArchive')}
        cancelLabel={t('portalCancel')}
        confirmVariant="danger"
        onCancel={() => setPendingArchiveDish(null)}
        onConfirm={() => {
          const target = pendingArchiveDish;
          setPendingArchiveDish(null);
          if (target) void onArchiveDish(target.id);
        }}
      />
    </View>
  );
};
