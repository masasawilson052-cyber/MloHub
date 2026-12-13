import React from 'react';
import { View, Text, TouchableOpacity, Image, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ThemeColors } from '../../../theme/palettes';
import { MenuItemEditorStyles } from './menuItemEditorStyles';
import { translate } from '../../../i18n/translate';

interface Props {
  previewUri: string | null;
  uploadStatus: string | null;
  isSaving: boolean;
  language: 'en' | 'sw';
  colors: ThemeColors;
  styles: MenuItemEditorStyles;
  onPickPhoto: () => void;
  onRemovePhoto: () => void;
}

export const MenuItemPhotoPicker: React.FC<Props> = ({
  previewUri,
  uploadStatus,
  isSaving,
  language,
  colors,
  styles,
  onPickPhoto,
  onRemovePhoto,
}) => (
  <View style={styles.fieldContainer}>
    <Text style={styles.fieldLabel}>
      {translate("restaurant.menuItemPhotoPicker.dishPhoto", language)}
    </Text>

    {previewUri ? (
      <View style={styles.photoPreviewCard}>
        <Image source={{ uri: previewUri }} style={styles.photoPreviewImage} resizeMode="cover" />
        <View style={styles.photoActionsRow}>
          <TouchableOpacity style={styles.photoActionBtn} onPress={onPickPhoto} disabled={isSaving}>
            <Ionicons name="camera-outline" size={16} color={colors.textPrimary} />
            <Text style={styles.photoActionText}>
              {translate("restaurant.menuItemPhotoPicker.replacePhoto", language)}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.photoActionBtn, styles.photoDeleteBtn]}
            onPress={onRemovePhoto}
            disabled={isSaving}
          >
            <Ionicons name="trash-outline" size={16} color={colors.danger} />
            <Text style={[styles.photoActionText, { color: colors.danger }]}>
              {translate("restaurant.menuItemPhotoPicker.removePhoto", language)}
            </Text>
          </TouchableOpacity>
        </View>
      </View>
    ) : (
      <View style={styles.photoEmptyPlaceholder}>
        <View style={styles.photoPlaceholderCircle}>
          <Ionicons name="image-outline" size={28} color={colors.textMuted} />
        </View>
        <Text style={styles.photoPlaceholderText}>
          {translate("restaurant.menuItemPhotoPicker.noPhotoSelectedNeutral", language)}
        </Text>
        <TouchableOpacity style={styles.photoSelectBtn} onPress={onPickPhoto} disabled={isSaving}>
          <Ionicons name="cloud-upload-outline" size={18} color={colors.onPrimary} />
          <Text style={styles.photoSelectBtnText}>
            {translate("restaurant.menuItemPhotoPicker.selectPhoto", language)}
          </Text>
        </TouchableOpacity>
      </View>
    )}

    {uploadStatus && (
      <View style={styles.uploadProgressRow}>
        <ActivityIndicator size="small" color={colors.primary} />
        <Text style={styles.uploadProgressText}>{uploadStatus}</Text>
      </View>
    )}
  </View>
);
