export type AppImagePreset = 'cover' | 'dishSquare' | 'dishCard' | 'logo';

export const IMAGE_PRESET_CONFIG: Record<AppImagePreset, { aspectRatio: number; widthPx: number }> = {
  cover: { aspectRatio: 16 / 9, widthPx: 800 },
  dishSquare: { aspectRatio: 1, widthPx: 400 },
  dishCard: { aspectRatio: 4 / 3, widthPx: 400 },
  logo: { aspectRatio: 1, widthPx: 160 },
};

/**
 * Applies Supabase Storage image transform sizing (400px cards, 800px headers)
 * without touching non-Supabase or already-transformed URLs.
 */
export function buildTransformedImageUri(uri: string, widthPx: number, quality = 75): string {
  if (!uri || !uri.includes('/storage/v1/object/public/')) return uri;
  const transformed = uri.replace('/storage/v1/object/public/', '/storage/v1/render/image/public/');
  const sep = transformed.includes('?') ? '&' : '?';
  return `${transformed}${sep}width=${widthPx}&quality=${quality}&resize=cover`;
}
