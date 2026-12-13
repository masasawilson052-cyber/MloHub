import React from 'react';
import { View, Text, TouchableOpacity, Image, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ThemeColors } from '../../../theme/palettes';
import { SettingsStyles } from './settingsStyles';
import { translate } from '../../../i18n/translate';

interface Props {
  styles: SettingsStyles;
  colors: ThemeColors;
  language: 'en' | 'sw';
  logoUrl: string;
  coverImageUrl: string;
  foodSpotPhotos: string[];
  uploadingTarget: 'logo' | 'cover' | 'gallery' | null;
  onUploadLogo: () => void;
  onRemoveLogo: () => void;
  onUploadCover: () => void;
  onRemoveCover: () => void;
  onAddGalleryPhoto: () => void;
  onRemoveGalleryPhoto: (index: number) => void;
}

export const SettingsMediaSection: React.FC<Props> = ({
  styles,
  colors,
  language,
  logoUrl,
  coverImageUrl,
  foodSpotPhotos,
  uploadingTarget,
  onUploadLogo,
  onRemoveLogo,
  onUploadCover,
  onRemoveCover,
  onAddGalleryPhoto,
  onRemoveGalleryPhoto,
}) => (
  <View style={styles.sectionCard}>
    <View style={styles.sectionHeader}>
      <Ionicons name="images-outline" size={20} color={colors.primary} />
      <View>
        <Text style={styles.sectionTitle}>
          {translate("restaurant.settingsMedia.restaurantBrandingMedia", language)}
        </Text>
        <Text style={styles.sectionSub}>
          {translate("restaurant.settingsMedia.uploadOfficialLogoCover", language)}
        </Text>
      </View>
    </View>

    <View style={styles.mediaRow}>
      <View style={styles.mediaCol}>
        <Text style={styles.inputLabel}>
          {translate("restaurant.settingsMedia.restaurantLogo11", language)}
        </Text>
        <View style={styles.logoBox}>
          {logoUrl ? (
            <Image source={{ uri: logoUrl }} style={styles.logoImage} resizeMode="cover" />
          ) : (
            <View style={styles.logoPlaceholder}>
              <Ionicons name="storefront-outline" size={36} color={colors.textMuted} />
            </View>
          )}
        </View>
        <View style={styles.mediaButtonRow}>
          <TouchableOpacity style={styles.mediaSmallBtn} onPress={onUploadLogo} disabled={uploadingTarget !== null}>
            <Ionicons name="cloud-upload-outline" size={14} color={colors.primary} />
            <Text style={styles.mediaSmallBtnText}>
              {logoUrl ? (translate("restaurant.earningsPayouts.replace", language)) : (translate("restaurant.settingsMedia.upload", language))}
            </Text>
          </TouchableOpacity>
          {logoUrl ? (
            <TouchableOpacity accessibilityLabel="Action"
              style={[styles.mediaSmallBtn, styles.mediaDeleteBtn]}
              onPress={onRemoveLogo}
              disabled={uploadingTarget !== null}
            >
              <Ionicons name="trash-outline" size={14} color={colors.error} />
            </TouchableOpacity>
          ) : null}
        </View>
      </View>

      <View style={[styles.mediaCol, { flex: 1.5 }]}>
        <Text style={styles.inputLabel}>
          {translate("restaurant.settingsMedia.coverBanner169", language)}
        </Text>
        <View style={styles.coverBox}>
          {coverImageUrl ? (
            <Image source={{ uri: coverImageUrl }} style={styles.coverImage} resizeMode="cover" />
          ) : (
            <View style={styles.coverPlaceholder}>
              <Ionicons name="image-outline" size={36} color={colors.textMuted} />
            </View>
          )}
        </View>
        <View style={styles.mediaButtonRow}>
          <TouchableOpacity style={styles.mediaSmallBtn} onPress={onUploadCover} disabled={uploadingTarget !== null}>
            <Ionicons name="cloud-upload-outline" size={14} color={colors.primary} />
            <Text style={styles.mediaSmallBtnText}>
              {coverImageUrl ? (translate("restaurant.earningsPayouts.replace", language)) : (translate("restaurant.settingsMedia.upload2", language))}
            </Text>
          </TouchableOpacity>
          {coverImageUrl ? (
            <TouchableOpacity accessibilityLabel="Action"
              style={[styles.mediaSmallBtn, styles.mediaDeleteBtn]}
              onPress={onRemoveCover}
              disabled={uploadingTarget !== null}
            >
              <Ionicons name="trash-outline" size={14} color={colors.error} />
            </TouchableOpacity>
          ) : null}
        </View>
      </View>
    </View>

    <View style={styles.gallerySection}>
      <View style={styles.galleryHeaderRow}>
        <View>
          <Text style={styles.inputLabel}>
            {translate("restaurant.settingsMedia.foodSpotGalleryPhotos", language)}
          </Text>
          <Text style={styles.galleryCountText}>
            {foodSpotPhotos.length} / 12 {translate("restaurant.settingsMedia.photos", language)}
          </Text>
        </View>
        {foodSpotPhotos.length < 12 && (
          <TouchableOpacity style={styles.addPhotoBtn} onPress={onAddGalleryPhoto} disabled={uploadingTarget !== null}>
            <Ionicons name="add-circle-outline" size={16} color={colors.onPrimary} />
            <Text style={styles.addPhotoBtnText}>{translate("restaurant.settingsMedia.addPhoto", language)}</Text>
          </TouchableOpacity>
        )}
      </View>

      <View style={styles.galleryGrid}>
        {foodSpotPhotos.map((photo, idx) => (
          <View key={`${photo}-${idx}`} style={styles.galleryThumbWrapper}>
            <Image source={{ uri: photo }} style={styles.galleryThumb} resizeMode="cover" />
            <TouchableOpacity accessibilityLabel="Action"
              style={styles.galleryThumbRemoveBtn}
              onPress={() => onRemoveGalleryPhoto(idx)}
              disabled={uploadingTarget !== null}
            >
              <Ionicons name="close-circle" size={20} color={colors.error} />
            </TouchableOpacity>
          </View>
        ))}
        {foodSpotPhotos.length === 0 && (
          <View style={styles.emptyGalleryBox}>
            <Ionicons name="images-outline" size={28} color={colors.textMuted} />
            <Text style={styles.emptyGalleryText}>
              {translate("restaurant.settingsMedia.noAdditionalSpotPhotos", language)}
            </Text>
          </View>
        )}
      </View>
    </View>

    {uploadingTarget && (
      <View style={styles.uploadIndicatorRow}>
        <ActivityIndicator size="small" color={colors.primary} />
        <Text style={styles.uploadIndicatorText}>
          {translate("restaurant.menuItemEditor.uploadingImageToCloud", language)}
        </Text>
      </View>
    )}
  </View>
);
