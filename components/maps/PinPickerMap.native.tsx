import React, { useEffect, useState } from 'react';
import { Platform, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import MapView, { Marker, PROVIDER_GOOGLE, Region } from 'react-native-maps';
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
  const [coords, setCoords] = useState({ latitude, longitude });
  const [landmark, setLandmark] = useState(initialLandmark);

  useEffect(() => {
    setCoords({ latitude, longitude });
  }, [latitude, longitude]);

  useEffect(() => {
    setLandmark(initialLandmark);
  }, [initialLandmark]);

  const region: Region = {
    latitude: coords.latitude,
    longitude: coords.longitude,
    latitudeDelta: 0.008,
    longitudeDelta: 0.008,
  };

  const handleCoordUpdate = (lat: number, lng: number) => {
    const next = { latitude: lat, longitude: lng, landmark };
    setCoords({ latitude: lat, longitude: lng });
    onChangeLocation(next);
  };

  return (
    <View style={styles.wrapper}>
      <View style={[styles.mapBox, { height, borderColor: colors.border }]}>
        <MapView
          style={StyleSheet.absoluteFill}
          provider={Platform.OS === 'android' ? PROVIDER_GOOGLE : undefined}
          initialRegion={region}
          region={region}
          onPress={(e) => {
            const { latitude: lat, longitude: lng } = e.nativeEvent.coordinate;
            handleCoordUpdate(lat, lng);
          }}
        >
          <Marker
            coordinate={coords}
            draggable
            onDragEnd={(e) => {
              const { latitude: lat, longitude: lng } = e.nativeEvent.coordinate;
              handleCoordUpdate(lat, lng);
            }}
          />
        </MapView>
      </View>

      <Text style={[styles.hintText, { color: colors.textSecondary }]}>
        {t('common.mapPin.dragHint')} ({coords.latitude.toFixed(5)}, {coords.longitude.toFixed(5)})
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
              onChangeLocation({ ...coords, landmark: txt });
            }}
            placeholder={t('common.mapPin.landmarkPlaceholder')}
            placeholderTextColor={colors.inputPlaceholder}
          />
          {onSave && (
            <TouchableOpacity
              accessibilityRole="button"
              style={[styles.saveBtn, { backgroundColor: colors.primary }]}
              onPress={() => onSave({ ...coords, landmark })}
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
