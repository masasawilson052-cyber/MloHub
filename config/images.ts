export function isImageTransformsEnabled(
  env: Record<string, string | undefined> = typeof process !== 'undefined' ? process.env : {}
): boolean {
  return String(env.EXPO_PUBLIC_IMAGE_TRANSFORMS || 'off').trim().toLowerCase() === 'on';
}
