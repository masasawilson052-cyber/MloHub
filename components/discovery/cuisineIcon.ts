import { Ionicons } from '@expo/vector-icons';

type IoniconName = React.ComponentProps<typeof Ionicons>['name'];

export function getCuisineIcon(cuisine?: string | null): IoniconName {
  const value = (cuisine || '').toLowerCase();
  if (value.includes('choma') || value.includes('grill') || value.includes('bbq')) {
    return 'flame-outline';
  }
  if (value.includes('cafe') || value.includes('coffee') || value.includes('chai') || value.includes('bakery')) {
    return 'cafe-outline';
  }
  if (value.includes('sea') || value.includes('fish') || value.includes('samaki') || value.includes('bahari')) {
    return 'fish-outline';
  }
  if (value.includes('fast') || value.includes('burger') || value.includes('chips')) {
    return 'fast-food-outline';
  }
  if (value.includes('pizza')) {
    return 'pizza-outline';
  }
  return 'restaurant-outline';
}
