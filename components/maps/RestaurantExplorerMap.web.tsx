import React from 'react';
import { Restaurant } from '../../types/domain';

export interface RestaurantExplorerMapProps {
  restaurants: Restaurant[];
  mapCenter: { lat: number; lng: number };
  zoomLevel: number;
  selectedId?: string;
  onSelectPin: (_restaurant: Restaurant) => void;
}

export const RestaurantExplorerMap: React.FC<RestaurantExplorerMapProps> = () => null;
