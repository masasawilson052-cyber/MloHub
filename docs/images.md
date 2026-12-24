# MloHub Image Loading & Supabase Transforms

## Feature Flag: `EXPO_PUBLIC_IMAGE_TRANSFORMS`

- **Default:** `off` (defined in `config/images.ts`, `isImageTransformsEnabled()`).
- **Why:** Supabase Storage Image Transformations (`/storage/v1/render/image/public/...`) require a **Supabase Pro** plan. On free/staging projects, `/render/image/public/` returns `403 FeatureNotEnabled`.
- **When `off`:** `buildTransformedImageUri()` returns the plain `/storage/v1/object/public/...` URL untouched, and `AppImage` uses a theme `surfaceMuted` placeholder instead of a tiny-blur transform URL.
- **When `on`:** `buildTransformedImageUri()` rewrites Supabase public object URLs to `/storage/v1/render/image/public/...?width=...&quality=...&resize=cover`. If a transformed URL still fails at runtime, `AppImage` logs one `MH-IMG-TRANSFORM` warning per session and retries the plain object URL once before showing the fallback tile.

## Callers & Modules

1. `config/images.ts` — reads `EXPO_PUBLIC_IMAGE_TRANSFORMS` (`on` / `off`).
2. `utils/imagePresets.ts` — `buildTransformedImageUri()`, `resolveImageFallbackOnError()`, and `IMAGE_PRESET_CONFIG`.
3. `components/ui/AppImage.tsx` — wraps `expo-image` with `contentFit="cover"`, `transition={200}`, `cachePolicy="memory-disk"`, plain-URL retry on transform failure, fork/plate fallback for food/covers, and initial-letter fallback for logos.
4. `components/ui/DishImage.tsx` — delegates to `AppImage` (or uses `FoodImage` where applicable).
