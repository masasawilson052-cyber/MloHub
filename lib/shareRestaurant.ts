import { Linking, Platform, Share } from 'react-native';
import { buildWhatsAppShareUrl } from '../utils/restaurantSeo';

export async function shareRestaurantLink(restaurant: { id: string; name: string }): Promise<void> {
  const webHost = (process.env.EXPO_PUBLIC_APP_URL || 'https://mlohub.co.tz').replace(/\/$/, '');
  const shareUrl = `${webHost}/restaurant/${restaurant.id}`;
  const text = `${restaurant.name} — ${shareUrl}`;
  try {
    if (Platform.OS === 'web' && typeof navigator !== 'undefined' && typeof navigator.share !== 'function') {
      await Linking.openURL(buildWhatsAppShareUrl(text));
      return;
    }
    await Share.share({
      title: restaurant.name,
      message: text,
      url: shareUrl,
    });
  } catch {
    // user cancelled share sheet
  }
}

export async function shareDishLink(params: {
  restaurantId: string;
  restaurantName: string;
  dishId: string;
  dishName: string;
}): Promise<void> {
  const webHost = (process.env.EXPO_PUBLIC_APP_URL || 'https://mlohub.co.tz').replace(/\/$/, '');
  const shareUrl = `${webHost}/restaurant/${params.restaurantId}?dish=${encodeURIComponent(params.dishId)}`;
  const text = `${params.dishName} @ ${params.restaurantName} — ${shareUrl}`;
  try {
    if (Platform.OS === 'web' && typeof navigator !== 'undefined' && typeof navigator.share !== 'function') {
      await Linking.openURL(buildWhatsAppShareUrl(text));
      return;
    }
    await Share.share({
      title: `${params.dishName} — ${params.restaurantName}`,
      message: text,
      url: shareUrl,
    });
  } catch {
    // user cancelled share sheet
  }
}
