import { Share } from 'react-native';

export async function shareRestaurantLink(restaurant: { id: string; name: string }): Promise<void> {
  const webHost = (process.env.EXPO_PUBLIC_APP_URL || 'https://mlohub.expo.app').replace(/\/$/, '');
  const shareUrl = `${webHost}/restaurant/${restaurant.id}`;
  try {
    await Share.share({
      title: restaurant.name,
      message: `${restaurant.name} — ${shareUrl}`,
      url: shareUrl,
    });
  } catch {
    // user cancelled share sheet
  }
}
