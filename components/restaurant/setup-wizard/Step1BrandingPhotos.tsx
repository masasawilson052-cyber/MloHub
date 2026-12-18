import { Typography } from '../../../theme/typography';
import React, { useState } from 'react';
import { View, Text, TouchableOpacity, Image, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Radii } from '../../../constants/theme';
import { ThemeColors } from '../../../theme/palettes';
import { RestaurantEntity } from '../../../types/entities';
import { StorageService } from '../../../services/StorageService';
import { translate } from '../../../i18n/translate';

interface Props {
  restaurant: RestaurantEntity;
  language: 'en' | 'sw';
  colors: ThemeColors;
  onSaveProfile: (updates: Partial<RestaurantEntity>) => Promise<void>;
  onComplete: () => Promise<void>;
  onSkip: () => void;
}

export const Step1BrandingPhotos: React.FC<Props> = ({
  restaurant,
  language,
  colors,
  onSaveProfile,
  onComplete,
  onSkip,
}) => {
  const [busy, setBusy] = useState<'cover' | 'logo' | null>(null);
  const [errMsg, setErrMsg] = useState('');
  const isSw = language === 'sw';

  const handleUpload = async (target: 'cover' | 'logo') => {
    setErrMsg('');
    setBusy(target);
    try {
      const picked = await StorageService.pickAndValidateImage({
        aspect: target === 'cover' ? [16, 9] : [1, 1],
        quality: 0.8,
      });
      if (!picked) return;
      if (target === 'cover') {
        const up = await StorageService.uploadRestaurantCover({
          restaurantId: restaurant.id,
          fileUri: picked.uri,
          mimeType: picked.mimeType,
        });
        await onSaveProfile({ coverImageUrl: up.publicUrl, coverCardUrl: up.cardUrl });
      } else {
        const up = await StorageService.uploadRestaurantLogo({
          restaurantId: restaurant.id,
          fileUri: picked.uri,
          mimeType: picked.mimeType,
        });
        await onSaveProfile({ logoUrl: up.publicUrl });
      }
      await onComplete();
    } catch (err: any) {
      setErrMsg(err?.message || (translate("restaurant.step1BrandingPhotos.failedToUploadPhoto", isSw ? 'sw' : 'en')));
    } finally {
      setBusy(null);
    }
  };

  return (
    <View style={{ gap: 12 }}>
      <Text style={{ fontSize: Typography.body.fontSize, fontWeight: '800', color: colors.textPrimary }}>
        {translate("restaurant.step1BrandingPhotos.1CoverPhotoLogo", isSw ? 'sw' : 'en')}
      </Text>
      <Text style={{ fontSize: Typography.bodySmall.fontSize, color: colors.textSecondary, lineHeight: 19 }}>
        {translate("restaurant.step1BrandingPhotos.aCrispHeaderPhoto", isSw ? 'sw' : 'en')}
      </Text>

      {/* Photo Tips & Sample Guide */}
      <View
        style={{
          backgroundColor: colors.primarySoft,
          borderRadius: Radii.md,
          padding: 12,
          gap: 6,
          borderWidth: 1,
          borderColor: colors.primary,
        }}
      >
        <Text style={{ fontSize: Typography.bodySmall.fontSize, fontWeight: '800', color: colors.primary }}>
          {translate("restaurant.step1BrandingPhotos.tipsForGreatFood", isSw ? 'sw' : 'en')}
        </Text>
        {[
          translate("restaurant.step1BrandingPhotos.shootInBrightDaylight", isSw ? 'sw' : 'en'),
          translate("restaurant.step1BrandingPhotos.placeThePlateIn", isSw ? 'sw' : 'en'),
          translate("restaurant.step1BrandingPhotos.noHeavyFiltersShow", isSw ? 'sw' : 'en'),
        ].map((tip) => (
          <Text key={tip} style={{ fontSize: Typography.caption.fontSize, color: colors.textPrimary }}>
            {tip}
          </Text>
        ))}
        <View
          style={{
            marginTop: 4,
            backgroundColor: colors.card,
            borderRadius: Radii.sm,
            padding: 8,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 10,
          }}
        >
          <View
            style={{
              width: 52,
              height: 40,
              borderRadius: 6,
              backgroundColor: colors.successSoft,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Ionicons name="sunny-outline" size={22} color={colors.success} />
          </View>
          <Text style={{ flex: 1, fontSize: Typography.caption.fontSize, color: colors.textSecondary }}>
            {translate("restaurant.step1BrandingPhotos.goodSampleBrightNatural", isSw ? 'sw' : 'en')}
          </Text>
        </View>
      </View>

      {/* Cover Photo Slot */}
      <View style={{ backgroundColor: colors.surface, borderRadius: Radii.md, borderWidth: 1, borderColor: colors.border, padding: 12, gap: 8 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Text style={{ fontSize: Typography.bodySmall.fontSize, fontWeight: '700', color: colors.textPrimary }}>
            {translate("restaurant.step1BrandingPhotos.coverPhoto169", isSw ? 'sw' : 'en')}
          </Text>
          {Boolean(restaurant.coverImageUrl) && <Ionicons name="checkmark-circle" size={18} color={colors.success} />}
        </View>
        {restaurant.coverImageUrl ? (
          <Image source={{ uri: restaurant.coverImageUrl }} style={{ width: '100%', height: 130, borderRadius: Radii.sm }} resizeMode="cover" />
        ) : null}
        <TouchableOpacity
          style={{ backgroundColor: colors.primary, paddingVertical: 11, borderRadius: Radii.sm, alignItems: 'center' }}
          onPress={() => void handleUpload('cover')}
          disabled={busy !== null}
        >
          {busy === 'cover' ? (
            <ActivityIndicator color={colors.onPrimary} />
          ) : (
            <Text style={{ color: colors.onPrimary, fontWeight: '800', fontSize: Typography.bodySmall.fontSize }}>
              {restaurant.coverImageUrl
                ? translate("restaurant.step1BrandingPhotos.changeCoverPhoto", isSw ? 'sw' : 'en')
                : translate("restaurant.step1BrandingPhotos.uploadCoverPhoto", isSw ? 'sw' : 'en')}
            </Text>
          )}
        </TouchableOpacity>
      </View>

      {/* Logo Slot */}
      <View style={{ backgroundColor: colors.surface, borderRadius: Radii.md, borderWidth: 1, borderColor: colors.border, padding: 12, gap: 8 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Text style={{ fontSize: Typography.bodySmall.fontSize, fontWeight: '700', color: colors.textPrimary }}>
            {translate("restaurant.step1BrandingPhotos.restaurantLogo11", isSw ? 'sw' : 'en')}
          </Text>
          {Boolean(restaurant.logoUrl) && <Ionicons name="checkmark-circle" size={18} color={colors.success} />}
        </View>
        {restaurant.logoUrl ? (
          <Image source={{ uri: restaurant.logoUrl }} style={{ width: 72, height: 72, borderRadius: 36 }} />
        ) : null}
        <TouchableOpacity
          style={{ borderWidth: 1, borderColor: colors.primary, backgroundColor: colors.card, paddingVertical: 10, borderRadius: Radii.sm, alignItems: 'center' }}
          onPress={() => void handleUpload('logo')}
          disabled={busy !== null}
        >
          {busy === 'logo' ? (
            <ActivityIndicator color={colors.primary} />
          ) : (
            <Text style={{ color: colors.primary, fontWeight: '800', fontSize: Typography.bodySmall.fontSize }}>
              {restaurant.logoUrl
                ? translate("restaurant.step1BrandingPhotos.changeLogo", isSw ? 'sw' : 'en')
                : translate("restaurant.step1BrandingPhotos.uploadLogo", isSw ? 'sw' : 'en')}
            </Text>
          )}
        </TouchableOpacity>
      </View>

      {!!errMsg && <Text style={{ fontSize: Typography.caption.fontSize, color: colors.danger, fontWeight: '700' }}>{errMsg}</Text>}

      <View style={{ flexDirection: 'row', gap: 10 }}>
        <TouchableOpacity
          style={{ flex: 1, borderWidth: 1, borderColor: colors.border, borderRadius: Radii.md, paddingVertical: 12, alignItems: 'center' }}
          onPress={onSkip}
        >
          <Text style={{ color: colors.textSecondary, fontWeight: '700' }}>
            {translate("restaurant.step1BrandingPhotos.skipForNow", isSw ? 'sw' : 'en')}
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={{ flex: 1.4, backgroundColor: colors.primary, borderRadius: Radii.md, paddingVertical: 12, alignItems: 'center' }}
          onPress={() => void onComplete()}
        >
          <Text style={{ color: colors.onPrimary, fontWeight: '800' }}>
            {translate("restaurant.step1BrandingPhotos.continue", isSw ? 'sw' : 'en')}
          </Text>
        </TouchableOpacity>
      </View>
    </View>
  );
};
