import React from 'react';
import { Redirect } from 'expo-router';
import { runtimeConfig } from '../../lib/runtimeConfig';

export function isDevUiGalleryAllowed(isProduction = runtimeConfig.isProduction): boolean {
  return process.env.EXPO_PUBLIC_APP_ENV !== 'production' && !isProduction;
}

export default function DevUiGalleryRoute() {
  if (!isDevUiGalleryAllowed()) {
    return <Redirect href="/" />;
  }
  const mod = require('../../tools/ui-gallery/UiGalleryScreen');
  const DevUiGalleryScreen = mod?.default;
  if (!DevUiGalleryScreen) {
    return <Redirect href="/" />;
  }
  return <DevUiGalleryScreen />;
}
