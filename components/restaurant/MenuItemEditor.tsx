import { log } from '../../lib/log';
import React, { useState, useEffect, useMemo } from 'react';
import { Modal, View, Text, TouchableOpacity, ScrollView } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { MenuItem, MenuCategory, MenuModifierGroup } from '../../types/domain';
import { Button } from '../ui/Button';
import {
  StorageService,
  generateUuid,
  PickedImageResult,
  MediaUploadResult,
} from '../../services/StorageService';
import { MenuRepository } from '../../repositories/menus.repository';
import { MenuModifierEditor } from './MenuModifierEditor';
import { MenuItemPhotoPicker } from './menu/MenuItemPhotoPicker';
import { MenuItemFormFields } from './menu/MenuItemFormFields';
import { createMenuItemEditorStyles } from './menu/menuItemEditorStyles';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { translate } from '../../i18n/translate';
import { formatNumber } from '../../utils/format';

export interface BranchPriceOverride {
  branchId: string;
  branchName: string;
  customPriceTzs?: number;
}

export interface MenuItemEditorProps {
  visible: boolean;
  item: MenuItem | null;
  restaurantId?: string;
  categories: MenuCategory[];
  branches?: { id: string; name: string }[];
  branchOverrides?: BranchPriceOverride[];
  onSave: (
    savedItem: Partial<MenuItem>,
    branchOverrides?: BranchPriceOverride[],
    modifiers?: MenuModifierGroup[],
    options?: { confirmLargePriceChange?: boolean }
  ) => Promise<void>;
  onClose: () => void;
  language?: 'en' | 'sw';
}

export const MenuItemEditor: React.FC<MenuItemEditorProps> = ({
  visible,
  item,
  restaurantId,
  categories,
  branches = [],
  branchOverrides = [],
  onSave,
  onClose,
  language = 'en',
}) => {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const styles = useMemo(() => createMenuItemEditorStyles(colors), [colors]);

  const [nameEn, setNameEn] = useState(item?.nameEn || item?.name || '');
  const [nameSw, setNameSw] = useState(item?.nameSw || '');
  const [descEn, setDescEn] = useState(item?.descriptionEn || item?.description || '');
  const [descSw] = useState(item?.descriptionSw || '');
  const initialPrice = item?.basePrice ?? item?.priceTzs;
  const [basePriceTzs, setBasePriceTzs] = useState(initialPrice ? String(initialPrice) : '');
  const [prepTime, setPrepTime] = useState(item?.preparationMinutes ? String(item.preparationMinutes) : '');
  const [photoUrl] = useState(item?.photoUrl || item?.imageUrl || '');
  const [previewUri, setPreviewUri] = useState<string | null>(item?.photoUrl || item?.imageUrl || null);
  const [pendingImage, setPendingImage] = useState<PickedImageResult | null>(null);
  const [isPhotoRemoved, setIsPhotoRemoved] = useState(false);
  const [uploadStatus, setUploadStatus] = useState<string | null>(null);
  const [dietaryTags, setDietaryTags] = useState<string[]>(item?.dietaryTags || []);
  const [spiceLevel, setSpiceLevel] = useState<'Mild' | 'Medium' | 'Hot' | 'Very Hot'>(
    (item?.spiceLevel as any) || 'Mild'
  );
  const [isAvailable, setIsAvailable] = useState(item?.isAvailable ?? true);
  const [categoryId, setCategoryId] = useState(item?.categoryId || '');
  const [localBranchPrices, setLocalBranchPrices] = useState<{ [branchId: string]: string }>(() => {
    const init: { [branchId: string]: string } = {};
    branchOverrides.forEach((b) => {
      if (b.customPriceTzs) init[b.branchId] = String(b.customPriceTzs);
    });
    return init;
  });
  const [modifierGroups, setModifierGroups] = useState<MenuModifierGroup[]>([]);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [pendingLargePrice, setPendingLargePrice] = useState<{ oldPrice: number; newPrice: number } | null>(null);

  useEffect(() => {
    if (!item?.id) {
      setModifierGroups([]);
      return;
    }
    let isMounted = true;
    MenuRepository.getModifiersForItem(item.id)
      .then((mods) => {
        if (isMounted) setModifierGroups(mods);
      })
      .catch((err) => {
        log.warn('[MenuItemEditor] Failed to load modifiers:', err);
      });
    return () => {
      isMounted = false;
    };
  }, [item?.id]);

  if (!visible) return null;

  const toggleTag = (tag: string) => {
    setDietaryTags((prev) =>
      prev.includes(tag) ? prev.filter((tagItem) => tagItem !== tag) : [...prev, tag]
    );
  };

  const handlePickPhoto = async () => {
    try {
      setErrorMsg(null);
      setUploadStatus(translate("restaurant.menuItemEditor.selectingImage", language));
      const picked = await StorageService.pickAndValidateImage({ aspect: [16, 9], quality: 0.8 });
      if (picked) {
        setPendingImage(picked);
        setPreviewUri(picked.uri);
        setIsPhotoRemoved(false);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to select image.');
    } finally {
      setUploadStatus(null);
    }
  };

  const handleRemovePhoto = () => {
    setPendingImage(null);
    setPreviewUri(null);
    setIsPhotoRemoved(true);
  };

  const handleSave = async (confirmLargePriceChange = false) => {
    if (!nameEn.trim()) {
      setErrorMsg('Please enter dish name (English).');
      return;
    }
    const parsedBase = Number(basePriceTzs.trim().replace(/,/g, ''));
    if (!Number.isSafeInteger(parsedBase) || parsedBase <= 0) {
      setErrorMsg('Please enter a valid base price in TZS.');
      return;
    }
    if (pendingImage && !restaurantId) {
      setErrorMsg('Select a restaurant before uploading a photo.');
      return;
    }
    const invalidOverride = Object.values(localBranchPrices).some(
      (value) =>
        value.trim() !== '' &&
        (!Number.isSafeInteger(Number(value.replace(/,/g, ''))) || Number(value.replace(/,/g, '')) <= 0)
    );
    if (invalidOverride) {
      setErrorMsg('Branch prices must be positive whole amounts in TZS.');
      return;
    }
    try {
      if (modifierGroups.length > 0) MenuRepository.validateModifierGroups(modifierGroups);
    } catch (valErr: any) {
      setErrorMsg(valErr?.message || 'Invalid modifier configuration.');
      return;
    }

    let uploadedMedia: MediaUploadResult | null = null;
    const targetItemId = item?.id || generateUuid();
    const oldPhotoUrl = item?.photoUrl || item?.imageUrl;
    let finalPhotoUrl = isPhotoRemoved ? '' : (photoUrl.trim() || undefined);
    let finalPhotoCardUrl = isPhotoRemoved ? '' : (item?.photoCardUrl || undefined);

    try {
      setIsSaving(true);
      setErrorMsg(null);
      if (confirmLargePriceChange) setPendingLargePrice(null);

      if (pendingImage && restaurantId) {
        setUploadStatus(translate("restaurant.menuItemEditor.uploadingImageToCloud", language));
        uploadedMedia = await StorageService.uploadMenuItemPhoto({
          restaurantId,
          menuItemId: targetItemId,
          fileUri: pendingImage.uri,
          mimeType: pendingImage.mimeType,
          language: language === 'sw' ? 'sw' : 'en',
        });
        finalPhotoUrl = uploadedMedia.publicUrl;
        if (uploadedMedia.cardUrl) finalPhotoCardUrl = uploadedMedia.cardUrl;
      }

      setUploadStatus(translate("restaurant.menuItemEditor.savingMenuChanges", language));

      const partialItem: Partial<MenuItem> = {
        id: targetItemId,
        name: nameEn.trim(),
        nameEn: nameEn.trim(),
        nameSw: nameSw.trim() || undefined,
        description: descEn.trim() || undefined,
        descriptionEn: descEn.trim() || undefined,
        descriptionSw: descSw.trim() || undefined,
        categoryId: categoryId || undefined,
        basePrice: parsedBase,
        priceTzs: parsedBase,
        photoUrl: isPhotoRemoved ? '' : finalPhotoUrl,
        imageUrl: isPhotoRemoved ? '' : finalPhotoUrl,
        photoCardUrl: isPhotoRemoved ? '' : finalPhotoCardUrl,
        preparationMinutes: parseInt(prepTime, 10) || 20,
        dietaryTags,
        spiceLevel,
        isAvailable,
      };

      const updatedOverrides: BranchPriceOverride[] = branches.map((b) => ({
        branchId: b.id,
        branchName: b.name,
        customPriceTzs: localBranchPrices[b.id]
          ? Number(localBranchPrices[b.id].replace(/,/g, ''))
          : undefined,
      }));

      await onSave(partialItem, updatedOverrides, modifierGroups, { confirmLargePriceChange });

      if (modifierGroups.length > 0 || item?.id) {
        await MenuRepository.replaceModifiersForItem(targetItemId, modifierGroups).catch((e) => {
          log.warn('[MenuItemEditor] Failed to persist modifiers:', e);
        });
      }
      if ((pendingImage || isPhotoRemoved) && oldPhotoUrl) {
        await StorageService.deleteMedia(oldPhotoUrl).catch(() => undefined);
      }

      onClose();
    } catch (err: any) {
      const msg = String(err?.message || '');
      if (msg.includes('LARGE_PRICE_CHANGE_CONFIRMATION_REQUIRED')) {
        setPendingLargePrice({
          oldPrice: Number(initialPrice || 0),
          newPrice: parsedBase,
        });
      } else {
        setErrorMsg(msg || 'Failed to save menu item.');
      }
    } finally {
      setIsSaving(false);
      setUploadStatus(null);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="slide">
      <View style={styles.modalOverlay}>
        <View style={styles.modalContainer}>
          <View style={styles.header}>
            <View>
              <Text style={styles.headerTitle}>
                {item
                  ? (translate("restaurant.menuItemEditor.editDish", language))
                  : (translate("restaurant.menuItemEditor.addNewDish", language))}
              </Text>
              <Text style={styles.headerSub}>
                {translate("restaurant.menuItemEditor.manageDishInformationBranch", language)}
              </Text>
            </View>
            <TouchableOpacity accessibilityLabel="Action" onPress={onClose} style={styles.closeBtn}>
              <Ionicons name="close" size={24} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>

          {pendingLargePrice && (
            <View style={styles.confirmBox}>
              <View style={styles.confirmHeader}>
                <Ionicons name="warning" size={18} color={colors.warning} />
                <Text style={styles.confirmTitle}>{t('portalLargePriceConfirmTitle')}</Text>
              </View>
              <Text style={styles.confirmText}>
                {`${t('portalLargePriceConfirmPrompt')} ${formatNumber(pendingLargePrice.oldPrice)} -> ${formatNumber(pendingLargePrice.newPrice)}`}
              </Text>
              <View style={styles.confirmActions}>
                <TouchableOpacity
                  style={styles.confirmSecondaryBtn}
                  onPress={() => setPendingLargePrice(null)}
                  disabled={isSaving}
                >
                  <Text style={styles.confirmSecondaryText}>{t('portalLargePriceGoBack')}</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.confirmPrimaryBtn}
                  onPress={() => void handleSave(true)}
                  disabled={isSaving}
                >
                  <Text style={styles.confirmPrimaryText}>{t('portalLargePriceConfirmSave')}</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}

          {errorMsg && (
            <View style={styles.errorBox}>
              <Ionicons name="alert-circle" size={16} color={colors.danger} />
              <Text style={styles.errorText}>{errorMsg}</Text>
            </View>
          )}

          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollBody}>
            <MenuItemFormFields
              nameEn={nameEn}
              nameSw={nameSw}
              descEn={descEn}
              categoryId={categoryId}
              basePriceTzs={basePriceTzs}
              prepTime={prepTime}
              spiceLevel={spiceLevel}
              dietaryTags={dietaryTags}
              isAvailable={isAvailable}
              categories={categories}
              branches={branches}
              localBranchPrices={localBranchPrices}
              language={language}
              colors={colors}
              styles={styles}
              onChangeNameEn={setNameEn}
              onChangeNameSw={setNameSw}
              onChangeDescEn={setDescEn}
              onChangeCategoryId={setCategoryId}
              onChangeBasePrice={(val) => {
                setBasePriceTzs(val);
                setPendingLargePrice(null);
              }}
              onChangePrepTime={setPrepTime}
              onChangeSpiceLevel={setSpiceLevel}
              onToggleTag={toggleTag}
              onToggleAvailable={() => setIsAvailable(!isAvailable)}
              onChangeBranchPrice={(branchId, val) =>
                setLocalBranchPrices((prev) => ({ ...prev, [branchId]: val }))
              }
            />

            <MenuItemPhotoPicker
              previewUri={previewUri}
              uploadStatus={uploadStatus}
              isSaving={isSaving}
              language={language}
              colors={colors}
              styles={styles}
              onPickPhoto={handlePickPhoto}
              onRemovePhoto={handleRemovePhoto}
            />

            <MenuModifierEditor groups={modifierGroups} onChangeGroups={setModifierGroups} language={language} />
          </ScrollView>

          <View style={styles.footer}>
            <Button title="Cancel" onPress={onClose} variant="outline" size="md" style={{ flex: 1 }} />
            <Button
              title={isSaving ? 'Saving Dish...' : 'Save & Publish Dish'}
              onPress={() => void handleSave(false)}
              loading={isSaving}
              variant="primary"
              size="md"
              style={{ flex: 2 }}
            />
          </View>
        </View>
      </View>
    </Modal>
  );
};
