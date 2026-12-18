# Tech Debt — Whole-Repo File-Size Exemption List (> 400 Lines)

`scripts/check-file-size.ts` enforces the **400-line ceiling** across the entire application codebase
(`app/`, `components/`, `hooks/`, `repositories/`, `services/`, and `utils/`), plus stricter 200/300-line
ceilings for newly refactored screens.

In Prompt P3-0, all 5 files targeted by Phase 3 were split below 400 lines and removed from this list:
- `components/restaurant/IncomingOrdersPanel.tsx` (+ `orders/IncomingOrderCard.tsx`, `orders/IncomingOrderModals.tsx`, `orders/incomingOrdersStyles.ts`)
- `components/restaurant/AnalyticsPanel.tsx` (+ `analytics/AnalyticsLowerSections.tsx`, `analytics/analyticsStyles.ts`)
- `components/restaurant/BranchManager.tsx` (+ `branches/BranchEditorModal.tsx`, `branches/branchManagerStyles.ts`)
- `repositories/restaurants.repository.ts` (+ `restaurants/queries.repository.ts`, `restaurants/launch.repository.ts`)
- `repositories/menus.repository.ts` (+ `menus/branchMenus.repository.ts`, `menus/menuModifiers.repository.ts`)

The following untouched legacy files remain above 400 lines and are explicitly exempted until their
next dedicated refactor. `scripts/check-file-size.ts` reads this table directly as its allowlist.

| File | Lines |
| --- | ---: |
| `app/(tabs)/profile.tsx` | 722 |
| `app/auth/activate-restaurant.tsx` | 552 |
| `app/auth/reset-password.tsx` | 536 |
| `app/compare.tsx` | 487 |
| `app/payments.tsx` | 847 |
| `components/GoogleMapView.tsx` | 505 |
| `components/LocationModal.tsx` | 541 |
| `components/ReservationModal.tsx` | 658 |
| `components/RestaurantCard.tsx` | 424 |
| `components/WelcomeSheet.tsx` | 448 |
| `components/admin/AdminActionInbox.tsx` | 447 |
| `components/admin/AdminMobileNav.tsx` | 427 |
| `components/admin/AuditLogViewer.tsx` | 634 |
| `components/admin/MarketValidationDashboard.tsx` | 520 |
| `components/admin/PlatformAnalytics.tsx` | 551 |
| `components/admin/RestaurantsManager.tsx` | 630 |
| `components/cart/CartDrawer.tsx` | 457 |
| `components/checkout/OrderConfirmationView.tsx` | 411 |
| `components/checkout/OrderReviewModal.tsx` | 574 |
| `components/checkout/PaymentRetryModal.tsx` | 426 |
| `components/discovery/DishCard.tsx` | 605 |
| `components/discovery/DishDetailModal.tsx` | 408 |
| `components/menu/MenuItemCustomizationModal.tsx` | 895 |
| `components/navigation/CustomerDesktopNav.tsx` | 578 |
| `components/orders/OrderRatingSheet.tsx` | 432 |
| `components/profile/SavedAddressesModal.tsx` | 533 |
| `components/restaurant-page/MenuSection.tsx` | 401 |
| `components/restaurant-page/RestaurantDecisionFacts.tsx` | 413 |
| `components/restaurant/MenuModifierEditor.tsx` | 548 |
| `components/restaurant/ReservationManager.tsx` | 449 |
| `components/restaurant/RestaurantMobileNav.tsx` | 410 |
| `components/trust/ReportDiscrepancyModal.tsx` | 416 |
| `repositories/branchOperations.repository.ts` | 474 |
| `repositories/customMeals.repository.ts` | 849 |
| `repositories/orders.repository.ts` | 615 |
| `repositories/payouts.repository.ts` | 512 |
| `services/AdminOnboardingService.ts` | 806 |
| `services/AnalyticsService.ts` | 494 |
| `services/MerchantVerificationService.ts` | 424 |
| `services/OrderPipelineService.ts` | 436 |
| `services/OrderService.ts` | 438 |
| `services/PaymentGatewayService.ts` | 685 |
| `services/RealtimeService.ts` | 419 |
| `services/StorageService.ts` | 680 |
| `services/StoreEvidenceService.ts` | 554 |
| `services/TrustService.ts` | 590 |
| `services/cart/cartCore.ts` | 749 |
| `services/demo/DemoAuthAdapter.ts` | 901 |
| `services/notifications/NotificationEngine.ts` | 544 |

> **Rule**: No new file and no refactored file anywhere in `app/`, `components/`, `hooks/`,
> `repositories/`, `services/`, or `utils/` may exceed 400 lines. Whenever one of the legacy files
> above is refactored, split it below 400 lines and remove it from this table.

## ClientErrorLogger Retirement (P8-2)
- `services/clientErrorLogger.ts` (`log_client_error_secure`) runs in parallel with Sentry (`lib/monitoring.ts`) for 14 days from `2026-12-18`.
- **Switch-off date:** `2027-01-01` (remove `ClientErrorLogger` client calls after 14 days of verified Sentry coverage; keep `client_errors` table until Phase 10).
