import { pickLocalized } from '../../../i18n/translate';
import React from 'react';
import { View, Text, TouchableOpacity, ScrollView, TextInput } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { MenuCategory } from '../../../types/domain';
import { ThemeColors } from '../../../theme/palettes';
import { MenuItemEditorStyles } from './menuItemEditorStyles';
import { translate } from '../../../i18n/translate';

const AVAILABLE_DIETARY_TAGS = ['Halal', 'Vegetarian', 'Vegan', 'High Protein', 'Gluten-Free', 'Spicy'];

interface Props {
  nameEn: string;
  nameSw: string;
  descEn: string;
  categoryId: string;
  basePriceTzs: string;
  prepTime: string;
  spiceLevel: 'Mild' | 'Medium' | 'Hot' | 'Very Hot';
  dietaryTags: string[];
  isAvailable: boolean;
  categories: MenuCategory[];
  branches: { id: string; name: string }[];
  localBranchPrices: { [branchId: string]: string };
  language: 'en' | 'sw';
  colors: ThemeColors;
  styles: MenuItemEditorStyles;
  onChangeNameEn: (v: string) => void;
  onChangeNameSw: (v: string) => void;
  onChangeDescEn: (v: string) => void;
  onChangeCategoryId: (v: string) => void;
  onChangeBasePrice: (v: string) => void;
  onChangePrepTime: (v: string) => void;
  onChangeSpiceLevel: (v: 'Mild' | 'Medium' | 'Hot' | 'Very Hot') => void;
  onToggleTag: (tag: string) => void;
  onToggleAvailable: () => void;
  onChangeBranchPrice: (branchId: string, val: string) => void;
}

export const MenuItemFormFields: React.FC<Props> = ({
  nameEn,
  nameSw,
  descEn,
  categoryId,
  basePriceTzs,
  prepTime,
  spiceLevel,
  dietaryTags,
  isAvailable,
  categories,
  branches,
  localBranchPrices,
  language,
  colors,
  styles,
  onChangeNameEn,
  onChangeNameSw,
  onChangeDescEn,
  onChangeCategoryId,
  onChangeBasePrice,
  onChangePrepTime,
  onChangeSpiceLevel,
  onToggleTag,
  onToggleAvailable,
  onChangeBranchPrice,
}) => (
  <>
    <View style={styles.fieldRow}>
      <View style={styles.fieldCol}>
        <Text style={styles.fieldLabel}>{translate("portal.ui.dishNameEnglish")}</Text>
        <TextInput style={styles.textInput} value={nameEn} onChangeText={onChangeNameEn} placeholder="e.g. Chicken Biryani" />
      </View>
      <View style={styles.fieldCol}>
        <Text style={styles.fieldLabel}>{translate("portal.ui.swahiliName")}</Text>
        <TextInput style={styles.textInput} value={nameSw} onChangeText={onChangeNameSw} placeholder="mf. Biriani ya Kuku" />
      </View>
    </View>

    <View style={styles.fieldRow}>
      <View style={styles.fieldCol}>
        <Text style={styles.fieldLabel}>{translate("portal.ui.menuCategory")}</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.catChipsRow}>
          {categories.map((c) => (
            <TouchableOpacity
              key={c.id}
              style={[styles.catChip, categoryId === c.id && styles.catChipActive]}
              onPress={() => onChangeCategoryId(c.id)}
            >
              <Text style={[styles.catChipText, categoryId === c.id && styles.catChipTextActive]}>
                {pickLocalized(language, c.nameEn, c.nameSw || c.nameEn)}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      </View>
      <View style={styles.fieldCol}>
        <Text style={styles.fieldLabel}>{translate("portal.ui.basePriceTzs")}</Text>
        <TextInput
          style={styles.textInput}
          value={basePriceTzs}
          onChangeText={onChangeBasePrice}
          keyboardType="numeric"
          placeholder="11000"
        />
      </View>
    </View>

    {branches.length > 1 && (
      <View style={styles.branchSection}>
        <View style={styles.branchSectionHeader}>
          <Ionicons name="git-branch-outline" size={16} color={colors.primary} />
          <Text style={styles.branchSectionTitle}>
            {translate("restaurant.menuItemFormFields.branchSpecificPricing", language)}
          </Text>
        </View>
        <Text style={styles.branchSectionSub}>{translate("portal.ui.leaveBlankToUseThe")}</Text>
        <View style={styles.branchInputsGrid}>
          {branches.map((b) => (
            <View key={b.id} style={styles.branchPriceRow}>
              <Text style={styles.branchNameText}>{b.name}</Text>
              <TextInput
                style={styles.branchPriceInput}
                value={localBranchPrices[b.id] || ''}
                onChangeText={(val) => onChangeBranchPrice(b.id, val)}
                placeholder={basePriceTzs || '11000'}
                keyboardType="numeric"
              />
            </View>
          ))}
        </View>
      </View>
    )}

    <View style={styles.fieldRow}>
      <View style={styles.fieldCol}>
        <Text style={styles.fieldLabel}>{translate("portal.ui.estPrepTimeMins")}</Text>
        <TextInput style={styles.textInput} value={prepTime} onChangeText={onChangePrepTime} keyboardType="numeric" placeholder="20" />
      </View>
      <View style={styles.fieldCol}>
        <Text style={styles.fieldLabel}>{translate("portal.ui.spiceLevel")}</Text>
        <View style={styles.spiceRow}>
          {(['Mild', 'Medium', 'Hot', 'Very Hot'] as const).map((level) => (
            <TouchableOpacity
              key={level}
              style={[styles.spicePill, spiceLevel === level && styles.spicePillActive]}
              onPress={() => onChangeSpiceLevel(level)}
            >
              <Text style={[styles.spicePillText, spiceLevel === level && styles.spicePillTextActive]}>
                {level}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>
    </View>

    <View style={styles.fieldContainer}>
      <Text style={styles.fieldLabel}>{translate("portal.ui.dietaryTags")}</Text>
      <View style={styles.tagsRow}>
        {AVAILABLE_DIETARY_TAGS.map((tag) => {
          const isSelected = dietaryTags.includes(tag);
          return (
            <TouchableOpacity
              key={tag}
              style={[styles.tagPill, isSelected && styles.tagPillActive]}
              onPress={() => onToggleTag(tag)}
            >
              <Text style={[styles.tagPillText, isSelected && styles.tagPillTextActive]}>
                {isSelected ? ` ${tag}` : `+ ${tag}`}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>

    <View style={styles.fieldContainer}>
      <Text style={styles.fieldLabel}>{translate("portal.ui.descriptionEnglish")}</Text>
      <TextInput
        style={[styles.textInput, styles.textArea]}
        value={descEn}
        onChangeText={onChangeDescEn}
        multiline
        numberOfLines={3}
        placeholder="Fragrant basmati rice served with tender chicken..."
      />
    </View>

    <View style={styles.availabilityRow}>
      <View>
        <Text style={styles.availTitle}>{translate("portal.ui.kitchenAvailability")}</Text>
        <Text style={styles.availSub}>
          {isAvailable ? 'Currently active on MloHub' : 'Marked unavailable / out of stock'}
        </Text>
      </View>
      <TouchableOpacity
        style={[styles.togglePill, isAvailable ? styles.toggleOn : styles.toggleOff]}
        onPress={onToggleAvailable}
      >
        <Text style={styles.toggleText}>{isAvailable ? 'Available ' : 'Sold Out '}</Text>
      </TouchableOpacity>
    </View>
  </>
);
