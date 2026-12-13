import { Colors } from '../../../theme/colors';
import React, { useState } from 'react';
import { View, Text, TouchableOpacity, Image, StyleSheet, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Spacing } from '../../../theme/spacing';
import { Radii } from '../../../theme/radius';
import { Typography } from '../../../theme/typography';
import { useTheme } from '../../../context/ThemeContext';
import { StorageService } from '../../../services/StorageService';
import { translate } from '../../../i18n/translate';

export interface PhotoEvidencePickerProps {
  userId: string;
  photoPath: string | null;
  onPhotoUploaded: (path: string | null) => void;
  language: 'en' | 'sw';
}

export const PhotoEvidencePicker: React.FC<PhotoEvidencePickerProps> = ({
  userId,
  photoPath,
  onPhotoUploaded,
  language,
}) => {
  const { colors } = useTheme();
  const [isUploading, setIsUploading] = useState(false);
  const [previewUri, setPreviewUri] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handlePickPhoto = async () => {
    setErrorMessage(null);
    try {
      const picked = await StorageService.pickAndValidateImage({
        aspect: [4, 3],
        quality: 0.8,
        language,
      });

      if (!picked) return;

      setPreviewUri(picked.uri);
      setIsUploading(true);

      const res = await StorageService.uploadOrderIssuePhoto({
        userId,
        fileUri: picked.uri,
        mimeType: picked.mimeType,
        language,
      });

      onPhotoUploaded(res.storagePath);
    } catch (err: any) {
      setErrorMessage(err.message || (translate("customer.photoEvidencePicker.photoUploadFailed", language)));
      setPreviewUri(null);
    } finally {
      setIsUploading(false);
    }
  };

  const handleRemove = () => {
    setPreviewUri(null);
    onPhotoUploaded(null);
    setErrorMessage(null);
  };

  return (
    <View style={styles.container}>
      <Text style={[styles.title, { color: colors.text }]}>
        {translate("customer.photoEvidencePicker.photoEvidenceOptional", language)}
      </Text>
      <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
        {translate("customer.photoEvidencePicker.helpsRestaurantAndSupport", language)}
      </Text>

      {previewUri || photoPath ? (
        <View style={[styles.previewContainer, { borderColor: colors.border }]}>
          {previewUri ? (
            <Image source={{ uri: previewUri }} style={styles.previewImage} />
          ) : (
            <View style={[styles.placeholderPreview, { backgroundColor: `${colors.primary}15` }]}>
              <Ionicons name="image-outline" size={32} color={colors.primary} />
              <Text style={[styles.uploadedText, { color: colors.text }]}>
                {translate("customer.photoEvidencePicker.photoAttached", language)}
              </Text>
            </View>
          )}

          <TouchableOpacity accessibilityLabel="Delete"
            style={[styles.removeBtn, { backgroundColor: colors.surface }]}
            onPress={handleRemove}
            activeOpacity={0.8}
          >
            <Ionicons name="trash-outline" size={18} color={colors.error} />
          </TouchableOpacity>
        </View>
      ) : (
        <TouchableOpacity
          style={[
            styles.uploadBox,
            {
              backgroundColor: colors.surface,
              borderColor: colors.border,
            },
          ]}
          onPress={handlePickPhoto}
          disabled={isUploading}
          activeOpacity={0.7}
        >
          {isUploading ? (
            <ActivityIndicator size="small" color={colors.primary} />
          ) : (
            <>
              <View style={[styles.iconCircle, { backgroundColor: `${colors.primary}15` }]}>
                <Ionicons name="camera-outline" size={24} color={colors.primary} />
              </View>
              <Text style={[styles.uploadText, { color: colors.primary }]}>
                {translate("customer.photoEvidencePicker.uploadEvidencePhoto", language)}
              </Text>
              <Text style={[styles.formatText, { color: colors.textSecondary }]}>
                JPG, PNG au WEBP
              </Text>
            </>
          )}
        </TouchableOpacity>
      )}

      {errorMessage ? (
        <Text style={[styles.errorText, { color: colors.error }]}>{errorMessage}</Text>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    marginVertical: Spacing.sm,
  },
  title: {
    ...Typography.heading3,
    fontWeight: '700',
    marginBottom: 2,
  },
  subtitle: {
    ...Typography.labelSmall,
    marginBottom: Spacing.sm,
  },
  uploadBox: {
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderRadius: Radii.lg,
    padding: Spacing.lg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Spacing.xs,
  },
  uploadText: {
    ...Typography.bodyMedium,
    fontWeight: '600',
  },
  formatText: {
    ...Typography.labelSmall,
    marginTop: 2,
  },
  previewContainer: {
    position: 'relative',
    borderRadius: Radii.lg,
    overflow: 'hidden',
    borderWidth: 1,
    height: 140,
  },
  previewImage: {
    width: '100%',
    height: '100%',
    resizeMode: 'cover',
  },
  placeholderPreview: {
    width: '100%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  uploadedText: {
    ...Typography.bodySmall,
    marginTop: Spacing.xs,
    fontWeight: '600',
  },
  removeBtn: {
    position: 'absolute',
    top: Spacing.xs,
    right: Spacing.xs,
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 3,
    shadowColor: Colors.black,
    shadowOpacity: 0.2,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 1 },
  },
  errorText: {
    ...Typography.labelSmall,
    marginTop: Spacing.xs,
  },
});
