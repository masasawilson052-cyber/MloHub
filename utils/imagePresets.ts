import { isImageTransformsEnabled } from '../config/images';

export type AppImagePreset = 'cover' | 'dishSquare' | 'dishCard' | 'logo';

export const IMAGE_PRESET_CONFIG: Record<AppImagePreset, { aspectRatio: number; widthPx: number }> = {
  cover: { aspectRatio: 16 / 9, widthPx: 800 },
  dishSquare: { aspectRatio: 1, widthPx: 400 },
  dishCard: { aspectRatio: 4 / 3, widthPx: 400 },
  logo: { aspectRatio: 1, widthPx: 160 },
};

/**
 * Applies Supabase Storage image transform sizing (400px cards, 800px headers)
 * only when EXPO_PUBLIC_IMAGE_TRANSFORMS=on (requires Supabase Pro).
 */
export function buildTransformedImageUri(
  uri: string,
  widthPx: number,
  quality = 75,
  transformsEnabled: boolean = isImageTransformsEnabled()
): string {
  if (!uri || !transformsEnabled || !uri.includes('/storage/v1/object/public/')) return uri;
  const transformed = uri.replace('/storage/v1/object/public/', '/storage/v1/render/image/public/');
  const sep = transformed.includes('?') ? '&' : '?';
  return `${transformed}${sep}width=${widthPx}&quality=${quality}&resize=cover`;
}

export function resolveImageFallbackOnError(params: {
  rawUri: string;
  currentUri: string;
}): { nextUri: string | null; usedPlainFallback: boolean; showPlaceholder: boolean } {
  const { rawUri, currentUri } = params;
  if (rawUri && currentUri !== rawUri) {
    return { nextUri: rawUri, usedPlainFallback: true, showPlaceholder: false };
  }
  return { nextUri: null, usedPlainFallback: false, showPlaceholder: true };
}
