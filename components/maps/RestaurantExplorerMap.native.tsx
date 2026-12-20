import React from 'react';
import { Platform, StyleSheet } from 'react-native';
import MapView, { Marker, PROVIDER_GOOGLE, Region } from 'react-native-maps';
import { Restaurant } from '../../types/domain';

export interface RestaurantExplorerMapProps {
  restaurants: Restaurant[];
  mapCenter: { lat: number; lng: number };
  zoomLevel: number;
  selectedId?: string;
  onSelectPin: (_restaurant: Restaurant) => void;
}

export const RestaurantExplorerMap: React.FC<RestaurantExplorerMapProps> = ({
  restaurants,
  mapCenter,
  zoomLevel,
  onSelectPin,
}) => {
  const delta = Math.max(0.005, 360 / Math.pow(2, zoomLevel));
  const region: Region = {
    latitude: mapCenter.lat,
    longitude: mapCenter.lng,
    latitudeDelta: delta,
    longitudeDelta: delta,
  };

  return (
    <MapView
      style={StyleSheet.absoluteFill}
      provider={Platform.OS === 'android' ? PROVIDER_GOOGLE : undefined}
      region={region}
    >
      {restaurants
        .filter((r) => typeof r.lat === 'number' && typeof r.lng === 'number')
        .map((r) => (
          <Marker
            key={r.id}
            coordinate={{ latitude: r.lat!, longitude: r.lng! }}
            title={r.name}
            description={r.address}
            onPress={() => onSelectPin(r)}
          />
        ))}
    </MapView>
  );
};
