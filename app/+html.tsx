import { ScrollViewStyleReset } from 'expo-router/html';
import type { PropsWithChildren } from 'react';
import { DarkTokens, LightTokens } from '../theme/tokens';

export default function Root({ children }: PropsWithChildren) {
  return (
    <html lang="sw">
      <head>
        <meta charSet="utf-8" />
        <meta httpEquiv="X-UA-Compatible" content="IE=edge" />
        <meta name="viewport" content="width=device-width, initial-scale=1, shrink-to-fit=no" />
        <meta name="theme-color" media="(prefers-color-scheme: light)" content={LightTokens.canvas} />
        <meta name="theme-color" media="(prefers-color-scheme: dark)" content={DarkTokens.bg} />
        <meta name="description" content="MloHub — Agiza chakula halisi karibu nawe Dar es Salaam." />
        {process.env.EXPO_PUBLIC_APP_ENV === 'staging' ? (
          <meta name="robots" content="noindex, nofollow" />
        ) : null}
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-status-bar-style" content="default" />
        <meta name="apple-mobile-web-app-title" content="MloHub" />
        <link rel="manifest" href="/manifest.webmanifest" />
        <link rel="icon" href="/favicon.ico" sizes="any" />
        <link rel="icon" type="image/png" sizes="16x16" href="/icons/favicon-16.png" />
        <link rel="icon" type="image/png" sizes="32x32" href="/icons/favicon-32.png" />
        <link rel="icon" type="image/png" sizes="48x48" href="/icons/favicon-48.png" />
        <link rel="apple-touch-icon" sizes="180x180" href="/icons/apple-touch-icon.png" />
        <style>{`
          @font-face { font-family: 'PlusJakartaSans_400Regular'; src: url('/fonts/PlusJakartaSans_400Regular.ttf') format('truetype'); font-weight: 400; font-style: normal; font-display: swap; }
          @font-face { font-family: 'PlusJakartaSans_600SemiBold'; src: url('/fonts/PlusJakartaSans_600SemiBold.ttf') format('truetype'); font-weight: 600; font-style: normal; font-display: swap; }
          @font-face { font-family: 'PlusJakartaSans_700Bold'; src: url('/fonts/PlusJakartaSans_700Bold.ttf') format('truetype'); font-weight: 700; font-style: normal; font-display: swap; }
          @font-face { font-family: 'PlusJakartaSans_800ExtraBold'; src: url('/fonts/PlusJakartaSans_800ExtraBold.ttf') format('truetype'); font-weight: 800; font-style: normal; font-display: swap; }
          @font-face { font-family: 'Plus Jakarta Sans'; src: url('/fonts/PlusJakartaSans_400Regular.ttf') format('truetype'); font-weight: 400; font-style: normal; font-display: swap; }
          @font-face { font-family: 'Plus Jakarta Sans'; src: url('/fonts/PlusJakartaSans_600SemiBold.ttf') format('truetype'); font-weight: 600; font-style: normal; font-display: swap; }
          @font-face { font-family: 'Plus Jakarta Sans'; src: url('/fonts/PlusJakartaSans_700Bold.ttf') format('truetype'); font-weight: 700; font-style: normal; font-display: swap; }
          @font-face { font-family: 'Plus Jakarta Sans'; src: url('/fonts/PlusJakartaSans_800ExtraBold.ttf') format('truetype'); font-weight: 800; font-style: normal; font-display: swap; }
          body { font-family: 'Plus Jakarta Sans', 'PlusJakartaSans_400Regular', system-ui, -apple-system, sans-serif; }
        `}</style>
        <ScrollViewStyleReset />
        <style>{`
          #mlohub-static-shell {
            position: fixed;
            inset: 0;
            z-index: 9999;
            overflow: hidden;
            padding: 20px 16px 40px;
            font-family: 'Plus Jakarta Sans', 'PlusJakartaSans_400Regular', system-ui, -apple-system, sans-serif;
            background: #F7F1E8;
            color: #14110F;
          }
          #mlohub-static-shell-inner { max-width: 1200px; margin: 0 auto; }
          #mlohub-static-shell h1 { font-size: 36px; line-height: 44px; font-weight: 800; margin: 0 0 8px; color: #C93C0C; }
          #mlohub-static-shell p { font-size: 16px; line-height: 24px; margin: 0 0 18px; color: #3C3632; }
          #mlohub-static-search {
            height: 44px; border-radius: 12px; background: #FFFBF5; border: 1px solid #E9DFD1;
            display: flex; align-items: center; padding: 0 14px; font-size: 14px; color: #6B645E; margin-bottom: 18px;
          }
          #mlohub-static-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 14px; }
          .mlohub-skel-card { height: 210px; border-radius: 16px; background: #F0E8DC; }
        `}</style>
      </head>
      <body>
        <main id="mlohub-static-shell" aria-label="MloHub">
          <div id="mlohub-static-shell-inner">
            <h1>MloHub</h1>
            <p>Agiza chakula halisi karibu nawe • Order real food near you</p>
            <div id="mlohub-static-search">Tafuta chakula au mgahawa • Search food or restaurants...</div>
            <div id="mlohub-static-grid">
              <div className="mlohub-skel-card" />
              <div className="mlohub-skel-card" />
              <div className="mlohub-skel-card" />
            </div>
          </div>
        </main>
        {children}
      </body>
    </html>
  );
}
