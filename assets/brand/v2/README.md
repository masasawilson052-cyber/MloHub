# MloHub brand files

## Customer app (com.mlohub.app)
- `customer/ios/icon-1024.png`: App Store / `ios.icon` (opaque, no rounded corners: iOS rounds it).
- `customer/store/play-store-icon-512.png`: Google Play listing icon (Play applies the mask).
- `customer/android/adaptive-foreground.png` + `adaptive-background.png` (#FF5A1F) + `adaptive-monochrome.png`: Android adaptive icon (432 px = 108 dp at 4x; the mark stays inside the 66 dp safe circle). Monochrome is used by Android 13+ themed icons.

## Partner app (com.mlohub.partner)
- Same files under `partner/`, ink background #14110F with the orange mark.

## Splash
- `splash/splash-icon-light.png` on #FF5A1F, `splash/splash-icon-dark.png` on #0F0F10.

## Notifications
- `notification/notification-icon.png` (96 px, white on transparent): Android status-bar icon. Android shows it as a silhouette, so it must stay white and transparent. Density versions are included.
- Accent colour for notifications: #FF5A1F.

## Web
- `web/favicon.ico` (16/32/48), `favicon-16/32/48.png`, `apple-touch-icon-180.png`, `android-chrome-192/512.png`, `maskable-512.png` (for the web manifest, purpose "maskable").

## Logos
- `logos/mlohub-orange|ink|white.svg/.png`: full "mlohub" lockups. Use orange on light pages, ink in the partner app, white on orange or photos.
- `logos/mlohub-app-icon.svg`, `mlohub-small-mark.svg` (fork + plate, for sizes under 32 px), `mlohub-partner-icon.svg`.

## Where they go in app.config.ts (Expo SDK 57)
Per variant (customer / partner):
- `icon` and `ios.icon` → icon-1024.png
- `android.adaptiveIcon` → `foregroundImage`, `backgroundColor` (or `backgroundImage`), `monochromeImage`
- `expo-splash-screen` plugin → `image: splash-icon-light.png`, `backgroundColor: '#FF5A1F'`, `imageWidth: 200`, `dark: { image: splash-icon-dark.png, backgroundColor: '#0F0F10' }`
- `expo-notifications` plugin → `icon: notification-icon.png`, `color: '#FF5A1F'`
- `web.favicon` → favicon-48.png
A new app build is needed for icon, splash and notification-icon changes (they are native files).
