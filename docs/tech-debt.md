# Restaurant Portal Tech Debt — Legacy Files Over 400 Lines

The restaurant portal refactor (prompt 25) split `app/restaurant-portal/index.tsx`,
`EarningsOverview.tsx`, `RestaurantSettings.tsx`, and every restaurant portal component touched
in this work to under 400 lines, enforced by `scripts/check-file-size.ts` via `npm run lint`.

The following untouched legacy files in `components/restaurant/` remain above the 400-line ceiling
and are explicitly allowlisted in `scripts/check-file-size.ts` until their next dedicated refactor:

| File | Lines (at refactor baseline) | Suggested Split |
| --- | ---: | --- |
| `components/restaurant/IncomingOrdersPanel.tsx` | 972 | Extract order card, accept/prep modal, reject modal, and stylesheet |
| `components/restaurant/AnalyticsPanel.tsx` | 963 | Extract KPI summary cards, charts, top dishes table, and stylesheet |
| `components/restaurant/MenuItemEditor.tsx` | 903 | Extract pricing/branch overrides section, image uploader, and stylesheet |
| `components/restaurant/BranchManager.tsx` | 795 | Extract branch form modal, location picker card, and stylesheet |
| `components/restaurant/MenuModifierEditor.tsx` | 554 | Extract modifier group card, option row editor, and stylesheet |
| `components/restaurant/ReservationManager.tsx` | 452 | Extract reservation card, filter bar, and stylesheet |
| `components/restaurant/RestaurantMobileNav.tsx` | 411 | Extract "More" drawer sheet and stylesheet |

> **Rule**: No new file and no refactored/touched file under `app/restaurant-portal/`,
> `components/restaurant/`, or `hooks/restaurant/` may exceed 400 lines. Whenever one of the
> legacy files above is modified in future work, split it below 400 lines and remove it from both
> this list and `LEGACY_ALLOWLIST` in `scripts/check-file-size.ts`.
