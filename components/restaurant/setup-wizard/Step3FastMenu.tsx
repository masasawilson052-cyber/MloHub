import { Typography } from '../../../theme/typography';
import React, { useState, useEffect } from 'react';
import { View, Text, TouchableOpacity, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Radii } from '../../../constants/theme';
import { ThemeColors } from '../../../theme/palettes';
import { MenuRepository } from '../../../repositories/menus.repository';
import { BranchRepository } from '../../../repositories/branches.repository';
import { StorageService } from '../../../services/StorageService';
import {
  STARTER_TEMPLATE_GROUPS, TANZANIAN_STARTER_DISHES, StarterTemplateGroup, StarterDishTemplate,
} from '../../../constants/tanzanianMenuTemplates';
import {
  AiMenuDraftDish, checkMenuImportStatus, extractDraftDishesFromPhoto, generateDishDescription,
} from '../../../services/MenuImportService';
import { MenuDraftReviewList } from './MenuDraftReviewList';
import { translate } from '../../../i18n/translate';

interface Props {
  restaurantId: string;
  branchId: string | null;
  cuisine?: string;
  existingMenuCount: number;
  menuPhotoPercent: number;
  language: 'en' | 'sw';
  colors: ThemeColors;
  onSaved: () => Promise<void>;
  onSkip: () => void;
}

export const Step3FastMenu: React.FC<Props> = ({
  restaurantId,
  branchId,
  cuisine,
  existingMenuCount,
  menuPhotoPercent,
  language,
  colors,
  onSaved,
  onSkip,
}) => {
  const isSw = language === 'sw';
  const [group, setGroup] = useState<StarterTemplateGroup>('MAMA_LISHE');
  const [drafts, setDrafts] = useState<AiMenuDraftDish[]>([]);
  const [aiEnabled, setAiEnabled] = useState(false);
  const [importingPhoto, setImportingPhoto] = useState(false);
  const [describingId, setDescribingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [errMsg, setErrMsg] = useState('');

  useEffect(() => {
    let active = true;
    checkMenuImportStatus(restaurantId).then((res) => {
      if (active) setAiEnabled(res.enabled);
    });
    return () => {
      active = false;
    };
  }, [restaurantId]);

  const templates = TANZANIAN_STARTER_DISHES.filter((t) => t.group === group);

  const toggleTemplate = (tpl: StarterDishTemplate) => {
    setDrafts((prev) => {
      if (prev.some((d) => d.id === tpl.id)) {
        return prev.filter((d) => d.id !== tpl.id);
      }
      return [
        ...prev,
        {
          id: tpl.id,
          name: tpl.nameEn,
          nameSw: tpl.nameSw,
          descriptionEn: tpl.descriptionEn,
          descriptionSw: tpl.descriptionSw,
          priceTzs: '', // Owner MUST type every price
          category: tpl.category,
        },
      ];
    });
  };

  const handleImportFromPhoto = async () => {
    setErrMsg('');
    setImportingPhoto(true);
    try {
      const picked = await StorageService.pickAndValidateImage({ quality: 0.8 });
      if (!picked) return;
      const res = await extractDraftDishesFromPhoto({
        restaurantId,
        imageUri: picked.uri,
        mimeType: picked.mimeType,
      });
      if (res.dishes.length === 0) {
        setErrMsg(translate("restaurant.step3FastMenu.couldNotReadDishes", isSw ? 'sw' : 'en'));
        return;
      }
      setDrafts((prev) => [...prev, ...res.dishes]);
    } catch (err: any) {
      setErrMsg(err?.message || (translate("restaurant.step3FastMenu.menuPhotoImportFailed", isSw ? 'sw' : 'en')));
    } finally {
      setImportingPhoto(false);
    }
  };

  const handleDescribe = async (draft: AiMenuDraftDish) => {
    if (!draft.name.trim() && !draft.nameSw.trim()) return;
    setErrMsg('');
    setDescribingId(draft.id);
    try {
      const res = await generateDishDescription({
        restaurantId,
        dishName: draft.nameSw || draft.name,
        cuisine,
      });
      setDrafts((prev) =>
        prev.map((d) =>
          d.id === draft.id
            ? { ...d, descriptionEn: res.descriptionEn || d.descriptionEn, descriptionSw: res.descriptionSw || d.descriptionSw }
            : d
        )
      );
    } catch (err: any) {
      setErrMsg(err?.message || 'Description assistant failed.');
    } finally {
      setDescribingId(null);
    }
  };

  const handleSaveAll = async () => {
    setErrMsg('');
    const invalid = drafts.find((d) => !d.name.trim() || !d.priceTzs.trim() || Number(d.priceTzs) <= 0);
    if (invalid) {
      setErrMsg(
        translate("restaurant.step3FastMenu.enterAValidTzs", isSw ? 'sw' : 'en', { v0: invalid.nameSw || invalid.name, v1: invalid.name })
      );
      return;
    }

    setSaving(true);
    try {
      let categories = await MenuRepository.listCategories(restaurantId);
      const ensureCategoryId = async (label: string): Promise<string> => {
        const key = (label || 'Main Dishes').trim().toLowerCase();
        const found = categories.find((c) => c.nameEn.toLowerCase() === key || c.nameSw.toLowerCase() === key);
        if (found) return found.id;
        const created = await MenuRepository.createCategory({
          restaurantId,
          nameEn: label || 'Main Dishes',
          nameSw: label || 'Vyakula Vikuu',
          displayOrder: categories.length + 1,
        });
        categories = [...categories, created];
        return created.id;
      };
      for (const d of drafts) {
        const categoryId = await ensureCategoryId(d.category || 'Main Dishes');
        await MenuRepository.createItem({
          restaurantId,
          categoryId,
          nameEn: d.name.trim(),
          nameSw: (d.nameSw || d.name).trim(),
          descriptionEn: d.descriptionEn.trim(),
          descriptionSw: d.descriptionSw.trim(),
          priceTzs: Math.round(Number(d.priceTzs)),
          isAvailable: true,
        });
      }
      // Run Prompt 24's confirm-prices check right after owner confirms and saves draft prices
      if (branchId) {
        await BranchRepository.confirmBranchPrices(branchId).catch(() => {});
      }
      setDrafts([]);
      await onSaved();
    } catch (err: any) {
      setErrMsg(err?.message || (translate("restaurant.step3FastMenu.failedToSaveDishes", isSw ? 'sw' : 'en')));
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={{ gap: 12 }}>
      <Text style={{ fontSize: Typography.body.fontSize, fontWeight: '800', color: colors.textPrimary }}>
        {translate("restaurant.step3FastMenu.3FastMenuSetup", isSw ? 'sw' : 'en')}
      </Text>
      <Text style={{ fontSize: Typography.bodySmall.fontSize, color: colors.textSecondary }}>
        {translate("restaurant.step3FastMenu.pickTanzanianStarterDishes", isSw ? 'sw' : 'en')}
      </Text>

      {/* Soft 60% Dish Photo Goal (non-blocking) */}
      <View style={{ backgroundColor: colors.surface, borderRadius: Radii.sm, borderWidth: 1, borderColor: colors.border, padding: 10, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Text style={{ fontSize: Typography.caption.fontSize, color: colors.textSecondary, flex: 1 }}>
          {translate("restaurant.step3FastMenu.softGoalAtLeast", isSw ? 'sw' : 'en', { v0: menuPhotoPercent, v1: existingMenuCount })}
        </Text>
        <Ionicons
          name={menuPhotoPercent >= 60 ? 'checkmark-circle' : 'camera-outline'}
          size={18}
          color={menuPhotoPercent >= 60 ? colors.success : colors.primary}
        />
      </View>

      {/* Optional AI Paper Menu Photo Import — HIDDEN when key or flag is missing */}
      {aiEnabled && (
        <TouchableOpacity
          style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: colors.primarySoft, borderWidth: 1, borderColor: colors.primary, borderRadius: Radii.md, paddingVertical: 11 }}
          onPress={() => void handleImportFromPhoto()}
          disabled={importingPhoto}
        >
          {importingPhoto ? (
            <ActivityIndicator color={colors.primary} />
          ) : (
            <>
              <Ionicons name="scan-outline" size={18} color={colors.primary} />
              <Text style={{ fontSize: Typography.bodySmall.fontSize, fontWeight: '800', color: colors.primary }}>
                {translate("restaurant.step3FastMenu.photoOfYourPaper", isSw ? 'sw' : 'en')}
              </Text>
            </>
          )}
        </TouchableOpacity>
      )}

      {/* Restaurant-type starter template pills */}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
        {STARTER_TEMPLATE_GROUPS.map((g) => {
          const active = group === g.id;
          return (
            <TouchableOpacity
              key={g.id}
              style={{ paddingHorizontal: 11, paddingVertical: 6, borderRadius: Radii.full, borderWidth: 1, borderColor: active ? colors.primary : colors.border, backgroundColor: active ? colors.primarySoft : colors.surface }}
              onPress={() => setGroup(g.id)}
            >
              <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '700', color: active ? colors.primary : colors.textSecondary }}>
                {isSw ? g.labelSw : g.labelEn}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
        {templates.map((tpl) => {
          const picked = drafts.some((d) => d.id === tpl.id);
          return (
            <TouchableOpacity
              key={tpl.id}
              style={{
                paddingHorizontal: 10,
                paddingVertical: 7,
                borderRadius: Radii.sm,
                borderWidth: 1,
                borderColor: picked ? colors.success : colors.border,
                backgroundColor: picked ? colors.successSoft : colors.card,
              }}
              onPress={() => toggleTemplate(tpl)}
            >
              <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '700', color: picked ? colors.success : colors.textPrimary }}>
                {picked ? '✓ ' : '+ '}
                {isSw ? tpl.nameSw : tpl.nameEn}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {!!errMsg && <Text style={{ fontSize: Typography.caption.fontSize, color: colors.danger, fontWeight: '700' }}>{errMsg}</Text>}

      <MenuDraftReviewList
        drafts={drafts}
        aiEnabled={aiEnabled}
        describingId={describingId}
        saving={saving}
        language={language}
        colors={colors}
        onChangeDraft={(id, patch) => setDrafts((prev) => prev.map((d) => (d.id === id ? { ...d, ...patch } : d)))}
        onRemoveDraft={(id) => setDrafts((prev) => prev.filter((d) => d.id !== id))}
        onGenerateDescription={(d) => void handleDescribe(d)}
        onSaveAll={() => void handleSaveAll()}
      />

      <TouchableOpacity
        style={{ borderWidth: 1, borderColor: colors.border, borderRadius: Radii.md, paddingVertical: 11, alignItems: 'center' }}
        onPress={onSkip}
      >
        <Text style={{ color: colors.textSecondary, fontWeight: '700' }}>
          {existingMenuCount > 0 ? (translate("restaurant.step1BrandingPhotos.continue", isSw ? 'sw' : 'en')) : translate("restaurant.step1BrandingPhotos.skipForNow", isSw ? 'sw' : 'en')}
        </Text>
      </TouchableOpacity>
    </View>
  );
};
