import { useState, useEffect } from 'react';
import { RestaurantEntity } from '../../types/entities';
import { StorageService } from '../../services/StorageService';
import { translate } from '../../i18n/translate';

interface UseSettingsMediaParams {
  restaurant: RestaurantEntity;
  language: 'en' | 'sw';
  onSaveProfile: (updates: Partial<RestaurantEntity>) => Promise<void>;
  showToast: (opts: { message: string; type: 'success' | 'error' | 'warning' | 'info' }) => void;
  t: (key: any) => string;
}

export function useSettingsMedia({
  restaurant,
  language,
  onSaveProfile,
  showToast,
  t,
}: UseSettingsMediaParams) {
  const [logoUrl, setLogoUrl] = useState(restaurant.logoUrl || '');
  const [coverImageUrl, setCoverImageUrl] = useState(restaurant.coverImageUrl || '');
  const [foodSpotPhotos, setFoodSpotPhotos] = useState<string[]>(restaurant.foodSpotPhotos || []);
  const [uploadingTarget, setUploadingTarget] = useState<'logo' | 'cover' | 'gallery' | null>(null);

  useEffect(() => {
    setLogoUrl(restaurant.logoUrl || '');
    setCoverImageUrl(restaurant.coverImageUrl || '');
    setFoodSpotPhotos(
      Array.isArray(restaurant.foodSpotPhotos)
        ? restaurant.foodSpotPhotos
        : restaurant.foodSpotPhotos
        ? [restaurant.foodSpotPhotos]
        : []
    );
  }, [restaurant]);

  const handleUploadLogo = async () => {
    try {
      setUploadingTarget('logo');
      const picked = await StorageService.pickAndValidateImage({ aspect: [1, 1], quality: 0.8 });
      if (!picked) return;
      const uploaded = await StorageService.uploadRestaurantLogo({
        restaurantId: restaurant.id,
        fileUri: picked.uri,
        mimeType: picked.mimeType,
      });
      const oldLogo = logoUrl;
      setLogoUrl(uploaded.publicUrl);
      await onSaveProfile({ logoUrl: uploaded.publicUrl });
      if (oldLogo) await StorageService.deleteMedia(oldLogo);
      showToast({ message: t('portalSettingsSaved'), type: 'success' });
    } catch (err: any) {
      showToast({ message: err?.message || t('portalSettingsSaveFailed'), type: 'error' });
    } finally {
      setUploadingTarget(null);
    }
  };

  const handleRemoveLogo = async () => {
    if (!logoUrl) return;
    try {
      setUploadingTarget('logo');
      const oldLogo = logoUrl;
      setLogoUrl('');
      await onSaveProfile({ logoUrl: '' });
      await StorageService.deleteMedia(oldLogo);
      showToast({ message: t('portalSettingsSaved'), type: 'success' });
    } catch (err: any) {
      showToast({ message: err?.message || t('portalSettingsSaveFailed'), type: 'error' });
    } finally {
      setUploadingTarget(null);
    }
  };

  const handleUploadCover = async () => {
    try {
      setUploadingTarget('cover');
      const picked = await StorageService.pickAndValidateImage({ aspect: [16, 9], quality: 0.8 });
      if (!picked) return;
      const uploaded = await StorageService.uploadRestaurantCover({
        restaurantId: restaurant.id,
        fileUri: picked.uri,
        mimeType: picked.mimeType,
      });
      const oldCover = coverImageUrl;
      setCoverImageUrl(uploaded.publicUrl);
      await onSaveProfile({ coverImageUrl: uploaded.publicUrl, coverCardUrl: uploaded.cardUrl });
      if (oldCover) await StorageService.deleteMedia(oldCover);
      showToast({ message: t('portalSettingsSaved'), type: 'success' });
    } catch (err: any) {
      showToast({ message: err?.message || t('portalSettingsSaveFailed'), type: 'error' });
    } finally {
      setUploadingTarget(null);
    }
  };

  const handleRemoveCover = async () => {
    if (!coverImageUrl) return;
    try {
      setUploadingTarget('cover');
      const oldCover = coverImageUrl;
      setCoverImageUrl('');
      await onSaveProfile({ coverImageUrl: '' });
      await StorageService.deleteMedia(oldCover);
      showToast({ message: t('portalSettingsSaved'), type: 'success' });
    } catch (err: any) {
      showToast({ message: err?.message || t('portalSettingsSaveFailed'), type: 'error' });
    } finally {
      setUploadingTarget(null);
    }
  };

  const handleAddGalleryPhoto = async () => {
    if (foodSpotPhotos.length >= 12) {
      showToast({
        message: translate("restaurant.useSettingsMedia.aMaximumOf12", language),
        type: 'warning',
      });
      return;
    }
    try {
      setUploadingTarget('gallery');
      const picked = await StorageService.pickAndValidateImage({ aspect: [4, 3], quality: 0.8 });
      if (!picked) return;
      const uploaded = await StorageService.uploadRestaurantPhoto({
        restaurantId: restaurant.id,
        fileUri: picked.uri,
        mimeType: picked.mimeType,
      });
      const updated = [...foodSpotPhotos, uploaded.publicUrl];
      setFoodSpotPhotos(updated);
      await onSaveProfile({ foodSpotPhotos: updated });
      showToast({ message: t('portalSettingsSaved'), type: 'success' });
    } catch (err: any) {
      showToast({ message: err?.message || t('portalSettingsSaveFailed'), type: 'error' });
    } finally {
      setUploadingTarget(null);
    }
  };

  const handleRemoveGalleryPhoto = async (index: number) => {
    const photoToRemove = foodSpotPhotos[index];
    if (!photoToRemove) return;
    try {
      setUploadingTarget('gallery');
      const updated = foodSpotPhotos.filter((_, i) => i !== index);
      setFoodSpotPhotos(updated);
      await onSaveProfile({ foodSpotPhotos: updated });
      await StorageService.deleteMedia(photoToRemove);
      showToast({ message: t('portalSettingsSaved'), type: 'success' });
    } catch (err: any) {
      showToast({ message: err?.message || t('portalSettingsSaveFailed'), type: 'error' });
    } finally {
      setUploadingTarget(null);
    }
  };

  return {
    logoUrl,
    coverImageUrl,
    foodSpotPhotos,
    uploadingTarget,
    handleUploadLogo,
    handleRemoveLogo,
    handleUploadCover,
    handleRemoveCover,
    handleAddGalleryPhoto,
    handleRemoveGalleryPhoto,
  };
}
