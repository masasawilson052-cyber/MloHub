import { Linking, Platform } from 'react-native';

export async function openInAppBrowser(url: string): Promise<void> {
  const target = (url || '').trim();
  if (!target) return;

  if (Platform.OS === 'web') {
    await Linking.openURL(target);
    return;
  }

  try {
    const WebBrowser = require('expo-web-browser');
    if (typeof WebBrowser?.openBrowserAsync === 'function') {
      await WebBrowser.openBrowserAsync(target);
      return;
    }
  } catch {
    // Fallback to Linking if expo-web-browser unavailable
  }
  await Linking.openURL(target);
}
