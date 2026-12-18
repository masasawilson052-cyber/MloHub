import React from 'react';
import UiGalleryScreen from './UiGalleryScreen';

export default function DevUiGalleryEntry() {
  if (process.env.NODE_ENV === 'production') {
    return null;
  }
  return <UiGalleryScreen />;
}
