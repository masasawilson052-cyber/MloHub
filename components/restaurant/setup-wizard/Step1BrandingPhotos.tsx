import React, { useState } from 'react';
import { View, Text, TouchableOpacity, Image, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Radii } from '../../../constants/theme';
import { ThemeColors } from '../../../theme/palettes';
import { RestaurantEntity } from '../../../db/types';
import { StorageService } from '../../../services/StorageService';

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
      setErrMsg(err?.message || (isSw ? 'Imeshindwa kupakia picha.' : 'Failed to upload photo.'));
    } finally {
      setBusy(null);
    }
  };

  return (
    <View style={{ gap: 12 }}>
      <Text style={{ fontSize: 16, fontWeight: '800', color: colors.textPrimary }}>
        {isSw ? '1. Picha ya jalada na nembo (Logo)' : '1. Cover photo & logo'}
      </Text>
      <Text style={{ fontSize: 13, color: colors.textSecondary, lineHeight: 19 }}>
        {isSw
          ? 'Picha nzuri ya chakula huongeza mauzo mara 5 zaidi. Pakia picha ya juu (cover) na nembo ya mgahawa wako.'
          : 'A crisp header photo drives 5x more orders in your first month. Upload your cover photo and restaurant logo.'}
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
        <Text style={{ fontSize: 12.5, fontWeight: '800', color: colors.primary }}>
          {isSw ? 'Vidokezo vya picha bora za chakula' : 'Tips for great food photos'}
        </Text>
        {[
          isSw ? '• Tumia mwanga wa asili (karibu na dirisha / mchana)' : '• Shoot in bright daylight near a window',
          isSw ? '• Weka sahani katikati ya picha, mezani pakiwa safi' : '• Place the plate in the middle on a clean table',
          isSw ? '• Usitumie vichujio (no filters) — onyesha chakula halisi' : '• No heavy filters — show the real dish clearly',
        ].map((tip) => (
          <Text key={tip} style={{ fontSize: 12, color: colors.textPrimary }}>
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
          <Text style={{ flex: 1, fontSize: 11.5, color: colors.textSecondary }}>
            {isSw
              ? 'Mfano mzuri: Mwanga mwangavu, sahani imejaa katikati, hakuna kivuli kizito.'
              : 'Good sample: Bright natural light, centered plate, crisp focus, no dark shadows.'}
          </Text>
        </View>
      </View>

      {/* Cover Photo Slot */}
      <View style={{ backgroundColor: colors.surface, borderRadius: Radii.md, borderWidth: 1, borderColor: colors.border, padding: 12, gap: 8 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Text style={{ fontSize: 13.5, fontWeight: '700', color: colors.textPrimary }}>
            {isSw ? 'Picha ya Jalada (Cover 16:9)' : 'Cover Photo (16:9)'}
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
            <Text style={{ color: colors.onPrimary, fontWeight: '800', fontSize: 13 }}>
              {restaurant.coverImageUrl
                ? isSw ? 'Badilisha Picha ya Jalada' : 'Change Cover Photo'
                : isSw ? 'Pakia Picha ya Jalada' : 'Upload Cover Photo'}
            </Text>
          )}
        </TouchableOpacity>
      </View>

      {/* Logo Slot */}
      <View style={{ backgroundColor: colors.surface, borderRadius: Radii.md, borderWidth: 1, borderColor: colors.border, padding: 12, gap: 8 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Text style={{ fontSize: 13.5, fontWeight: '700', color: colors.textPrimary }}>
            {isSw ? 'Nembo ya Mgahawa (Logo 1:1)' : 'Restaurant Logo (1:1)'}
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
            <Text style={{ color: colors.primary, fontWeight: '800', fontSize: 13 }}>
              {restaurant.logoUrl
                ? isSw ? 'Badilisha Nembo' : 'Change Logo'
                : isSw ? 'Pakia Nembo (Logo)' : 'Upload Logo'}
            </Text>
          )}
        </TouchableOpacity>
      </View>

      {!!errMsg && <Text style={{ fontSize: 12, color: colors.danger, fontWeight: '700' }}>{errMsg}</Text>}

      <View style={{ flexDirection: 'row', gap: 10 }}>
        <TouchableOpacity
          style={{ flex: 1, borderWidth: 1, borderColor: colors.border, borderRadius: Radii.md, paddingVertical: 12, alignItems: 'center' }}
          onPress={onSkip}
        >
          <Text style={{ color: colors.textSecondary, fontWeight: '700' }}>
            {isSw ? 'Ruka kwa sasa' : 'Skip for now'}
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={{ flex: 1.4, backgroundColor: colors.primary, borderRadius: Radii.md, paddingVertical: 12, alignItems: 'center' }}
          onPress={() => void onComplete()}
        >
          <Text style={{ color: colors.onPrimary, fontWeight: '800' }}>
            {isSw ? 'Endelea →' : 'Continue →'}
          </Text>
        </TouchableOpacity>
      </View>
    </View>
  );
};
