# MloHub Web Routing Architecture & Trade-offs

This note compares the three web routing modes for Expo Router on EAS Hosting, specifically for dynamic routes (`/restaurant/[id]`, `/o/[number]`, `/pay/[orderId]`).

## 1. Staying Static (`web.output: "static"`) + `generateStaticParams`

- **How it works:** Expo exports pre-rendered `.html` files for static routes and for every ID returned by `generateStaticParams()` at build time.
- **Pros:**
  - Zero server compute cost and fastest TTFB from EAS CDN edge.
  - `/restaurant/[id]` gets real per-restaurant `<title>` and Open Graph tags for WhatsApp/social link previews when pre-generated.
  - No server-side secrets or runtime SSR crashes.
- **Cons:**
  - EAS Hosting does **not** use `public/_redirects` for arbitrary path rewrites, so un-generated dynamic URLs (`/o/<number>`, `/pay/<orderId>`, or a restaurant added after the last build) return HTTP 404 `+not-found.html` on direct cold hits unless navigated to client-side or matched by a static alias.
  - Adding a new restaurant requires a web re-export (or client navigation from Home/Search) for its direct URL to return HTTP 200.

## 2. Full Server Output (`web.output: "server"`) on EAS Hosting

- **How it works:** Expo Router runs an EAS Hosting Worker/Node SSR handler on every request, rendering any `/restaurant/[id]`, `/o/[number]`, or `/pay/[orderId]` dynamically on the server.
- **Pros:**
  - Every dynamic URL (`/o/<number>` from SMS, `/pay/<orderId>`, newly created restaurants) returns HTTP 200 with matching SSR HTML and zero `#418` hydration mismatch.
  - Dynamic `<Head>` meta tags work even for brand-new restaurants without rebuilding.
- **Cons & SDK 57 Risks:**
  - `web.output: "server"` is still evolving across Expo SDK 55–57 (EAS Hosting adapter changes, Node/Edge runtime differences, `react-native-web` SSR quirks with `useWindowDimensions` / `SafeAreaProvider` / `AsyncStorage`).
  - Introduces per-request server latency, cold starts, and server-side error surface.
  - Requires careful audit of all module-top-level browser globals (`window`, `document`, `localStorage`) before switching.

## 3. Edge Middleware / Host Rewrites

- **How it works:** Keep `web.output: "static"`, and rewrite `/o/*` and `/pay/*` at the edge/CDN layer to their shell HTML (`/o/[number].html` / `/pay/[orderId].html`) or SPA fallback (`index.html`), while `/restaurant/*` uses `generateStaticParams` (plus fallback to `restaurant/[id].html`).
- **Pros:**
  - Preserves static CDN caching and avoids full SSR runtime complexity/SDK 57 churn.
  - Solves HTTP 404 on `/o/<number>` SMS deep links cleanly.
- **Cons:**
  - Depends on EAS Hosting supporting custom rewrite rules or a front proxy (Cloudflare Worker in front of `mlohub.co.tz`), because `public/_redirects` is ignored by EAS Hosting.

## Recommendation

1. **Now (FIX-4 / pre-launch):** Stay on `web.output: "static"` with `generateStaticParams` on `/restaurant/[id]`. This gives zero-cost CDN speed, passes `smoke:staging` 32/32, and avoids SDK 57 SSR instability.
2. **Next (before scaling SMS `/o/<number>` links in production):** Put a thin Cloudflare rewrite/Worker rule in front of the production domain (or adopt EAS Hosting rewrites if/when supported) to map `/o/*` -> `/o/[number].html`, `/pay/*` -> `/pay/[orderId].html`, and unknown `/restaurant/*` -> `/restaurant/[id].html`, instead of migrating the whole app to `web.output: "server"`.
