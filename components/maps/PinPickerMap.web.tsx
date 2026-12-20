import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { Typography } from '../../theme/typography';

export interface PinPickerMapProps {
  latitude: number;
  longitude: number;
  landmark?: string;
  onChangeLocation: (_coords: { latitude: number; longitude: number; landmark?: string }) => void;
  onSave?: (_coords: { latitude: number; longitude: number; landmark?: string }) => void;
  showLandmarkInput?: boolean;
  height?: number;
}

export const PinPickerMap: React.FC<PinPickerMapProps> = ({
  latitude,
  longitude,
  landmark: initialLandmark = '',
  onChangeLocation,
  onSave,
  showLandmarkInput = true,
  height = 220,
}) => {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const [landmark, setLandmark] = useState(initialLandmark);

  useEffect(() => {
    setLandmark(initialLandmark);
  }, [initialLandmark]);

  const embedUrl = `https://maps.google.com/maps?q=${latitude},${longitude}&z=16&output=embed`;

  return (
    <View style={styles.wrapper}>
      <View style={[styles.mapBox, { height, borderColor: colors.border }]}>
        <iframe
          title="MloHub Pin Preview"
          src={embedUrl}
          style={{ width: '100%', height: '100%', border: 'none' }}
          loading="lazy"
        />
      </View>

      <Text style={[styles.hintText, { color: colors.textSecondary }]}>
        {t('common.mapPin.coordsLabel')} ({latitude.toFixed(5)}, {longitude.toFixed(5)})
      </Text>

      {showLandmarkInput && (
        <View style={styles.landmarkRow}>
          <TextInput
            style={[
              styles.input,
              {
                backgroundColor: colors.inputBackground,
                borderColor: colors.border,
                color: colors.textPrimary,
              },
            ]}
            value={landmark}
            onChangeText={(txt) => {
              setLandmark(txt);
              onChangeLocation({ latitude, longitude, landmark: txt });
            }}
            placeholder={t('common.mapPin.landmarkPlaceholder')}
            placeholderTextColor={colors.inputPlaceholder}
          />
          {onSave && (
            <TouchableOpacity
              accessibilityRole="button"
              style={[styles.saveBtn, { backgroundColor: colors.primary }]}
              onPress={() => onSave({ latitude, longitude, landmark })}
            >
              <Text style={[styles.saveBtnText, { color: colors.onPrimary }]}>
                {t('common.mapPin.savePin')}
              </Text>
            </TouchableOpacity>
          )}
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  wrapper: {
    gap: 8,
  },
  mapBox: {
    width: '100%',
    borderRadius: 14,
    overflow: 'hidden',
    borderWidth: 1,
  },
  hintText: {
    ...Typography.caption,
  },
  landmarkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  input: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    ...Typography.bodySmall,
  },
  saveBtn: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveBtnText: {
    ...Typography.bodySmall,
    fontWeight: '700',
  },
});
