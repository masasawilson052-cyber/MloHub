import React from 'react';
import { View, Text, TouchableOpacity, Image, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ThemeColors } from '../../../theme/palettes';
import { SettingsStyles } from './settingsStyles';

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
          {language === 'sw' ? 'Picha na Nembo ya Mgahawa' : 'Restaurant Branding & Media'}
        </Text>
        <Text style={styles.sectionSub}>
          {language === 'sw'
            ? 'Pakia nembo, picha ya juu (cover), na picha za eneo la chakula (gallery)'
            : 'Upload official logo, cover banner, and food spot gallery photos'}
        </Text>
      </View>
    </View>

    <View style={styles.mediaRow}>
      <View style={styles.mediaCol}>
        <Text style={styles.inputLabel}>
          {language === 'sw' ? 'Nembo ya Mgahawa (Logo)' : 'Restaurant Logo (1:1)'}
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
              {logoUrl ? (language === 'sw' ? 'Badilisha' : 'Replace') : (language === 'sw' ? 'Weka Nembo' : 'Upload')}
            </Text>
          </TouchableOpacity>
          {logoUrl ? (
            <TouchableOpacity
              style={[styles.mediaSmallBtn, styles.mediaDeleteBtn]}
              onPress={onRemoveLogo}
              disabled={uploadingTarget !== null}
            >
              <Ionicons name="trash-outline" size={14} color="#ef4444" />
            </TouchableOpacity>
          ) : null}
        </View>
      </View>

      <View style={[styles.mediaCol, { flex: 1.5 }]}>
        <Text style={styles.inputLabel}>
          {language === 'sw' ? 'Picha ya Juu (Cover Banner 16:9)' : 'Cover Banner (16:9)'}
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
              {coverImageUrl ? (language === 'sw' ? 'Badilisha' : 'Replace') : (language === 'sw' ? 'Weka Cover' : 'Upload')}
            </Text>
          </TouchableOpacity>
          {coverImageUrl ? (
            <TouchableOpacity
              style={[styles.mediaSmallBtn, styles.mediaDeleteBtn]}
              onPress={onRemoveCover}
              disabled={uploadingTarget !== null}
            >
              <Ionicons name="trash-outline" size={14} color="#ef4444" />
            </TouchableOpacity>
          ) : null}
        </View>
      </View>
    </View>

    <View style={styles.gallerySection}>
      <View style={styles.galleryHeaderRow}>
        <View>
          <Text style={styles.inputLabel}>
            {language === 'sw' ? 'Picha za Mgahawa & Chakula' : 'Food Spot Gallery Photos'}
          </Text>
          <Text style={styles.galleryCountText}>
            {foodSpotPhotos.length} / 12 {language === 'sw' ? 'picha' : 'photos'}
          </Text>
        </View>
        {foodSpotPhotos.length < 12 && (
          <TouchableOpacity style={styles.addPhotoBtn} onPress={onAddGalleryPhoto} disabled={uploadingTarget !== null}>
            <Ionicons name="add-circle-outline" size={16} color={colors.onPrimary} />
            <Text style={styles.addPhotoBtnText}>{language === 'sw' ? 'Ongeza Picha' : 'Add Photo'}</Text>
          </TouchableOpacity>
        )}
      </View>

      <View style={styles.galleryGrid}>
        {foodSpotPhotos.map((photo, idx) => (
          <View key={`${photo}-${idx}`} style={styles.galleryThumbWrapper}>
            <Image source={{ uri: photo }} style={styles.galleryThumb} resizeMode="cover" />
            <TouchableOpacity
              style={styles.galleryThumbRemoveBtn}
              onPress={() => onRemoveGalleryPhoto(idx)}
              disabled={uploadingTarget !== null}
            >
              <Ionicons name="close-circle" size={20} color="#ef4444" />
            </TouchableOpacity>
          </View>
        ))}
        {foodSpotPhotos.length === 0 && (
          <View style={styles.emptyGalleryBox}>
            <Ionicons name="images-outline" size={28} color={colors.textMuted} />
            <Text style={styles.emptyGalleryText}>
              {language === 'sw' ? 'Bado hakuna picha za ziada za mgahawa' : 'No additional spot photos uploaded yet'}
            </Text>
          </View>
        )}
      </View>
    </View>

    {uploadingTarget && (
      <View style={styles.uploadIndicatorRow}>
        <ActivityIndicator size="small" color={colors.primary} />
        <Text style={styles.uploadIndicatorText}>
          {language === 'sw' ? 'Inapakia picha kwenye wingu...' : 'Uploading image to cloud storage...'}
        </Text>
      </View>
    )}
  </View>
);
