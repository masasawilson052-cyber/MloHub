import fs from 'node:fs';
import path from 'node:path';
import { formatCanonicalRating } from '../utils/ratingFormat';

export async function runP34ServerNumbersTruthSuite(): Promise<{ passed: number; failed: number }> {
  let passed = 0;
  let failed = 0;
  const assert = (cond: boolean, name: string) => {
    if (cond) {
      console.log(`  ✓ ${name}`);
      passed++;
    } else {
      console.error(`  ✗ FAIL: ${name}`);
      failed++;
    }
  };

  console.log('\n--- Prompt P3-4: Server Numbers, Canonical Ratings, Verification & Analytics ---');

  // 1. Canonical rating formatting identical across Home, Reviews, Health card
  assert(
    formatCanonicalRating({ average: 4.5, count: 8, isNew: false }, 'en') === '4.5 · 8 reviews',
    'Canonical rating formats 3+ reviews as "4.5 · 8 reviews" in EN'
  );
  assert(
    formatCanonicalRating({ average: 4.5, count: 8, isNew: false }, 'sw') === '4.5 · maoni 8',
    'Canonical rating formats 3+ reviews as "4.5 · maoni 8" in SW'
  );
  assert(
    formatCanonicalRating({ average: 4.9, count: 2, isNew: true }, 'en') === 'New',
    'Canonical rating shows "New" below 3 reviews in EN'
  );
  assert(
    formatCanonicalRating({ average: null, count: 0, isNew: true }, 'sw') === 'Mpya',
    'Canonical rating shows "Mpya" when no reviews in SW'
  );

  // 2. Verify Home, Reviews, and Health card ALL import & use formatCanonicalRating
  const homeSrc = fs.readFileSync(path.join(process.cwd(), 'components/restaurant/DashboardOverview.tsx'), 'utf8');
  const reviewsSrc = fs.readFileSync(path.join(process.cwd(), 'components/restaurant/ReviewsPanel.tsx'), 'utf8');
  const healthSrc = fs.readFileSync(path.join(process.cwd(), 'components/restaurant/health/RestaurantHealthCard.tsx'), 'utf8');
  assert(homeSrc.includes('formatCanonicalRating'), 'Home (DashboardOverview) uses formatCanonicalRating');
  assert(reviewsSrc.includes('formatCanonicalRating'), 'Reviews (ReviewsPanel) uses formatCanonicalRating');
  assert(healthSrc.includes('formatCanonicalRating'), 'Health card (RestaurantHealthCard) uses formatCanonicalRating');

  // 3. No invented aspect scores and no || 5 fallback in ReviewsPanel
  assert(
    !reviewsSrc.includes('(averageRating / 5) * 96') && !reviewsSrc.includes('(averageRating / 5) * 94'),
    'ReviewsPanel removed invented Food/Service/Delivery aspect scores'
  );
  assert(
    !reviewsSrc.includes('|| 5)'),
    'ReviewsPanel never defaults missing review ratings to 5 stars'
  );
  assert(
    reviewsSrc.includes('ratingSummary.aspects'),
    'ReviewsPanel renders real aspect averages from review_aspect_ratings'
  );

  // 4. Verification status & optional kitchen video
  assert(
    healthSrc.includes('portal.verification.verifiedYes') && healthSrc.includes('portal.verification.optionalVideo'),
    'RestaurantHealthCard uses canonical server verification status and marks kitchen video optional'
  );

  // 5. Server-computed order earnings breakdown (zero client math on IncomingOrderCard)
  const orderCardSrc = fs.readFileSync(path.join(process.cwd(), 'components/restaurant/orders/IncomingOrderCard.tsx'), 'utf8');
  assert(
    orderCardSrc.includes('order.earningsBreakdown') && orderCardSrc.includes('youReceiveTzs'),
    'IncomingOrderCard reads server earningsBreakdown.youReceiveTzs'
  );
  assert(
    orderCardSrc.includes('portal.earnings.customerPaid') && orderCardSrc.includes('commissionReason'),
    'IncomingOrderCard details show commission reason and labelled customer total'
  );

  // 6. Migration defines all P3-4 RPCs & rules
  const mig = fs.readFileSync(
    path.join(process.cwd(), 'supabase/migrations/20261213000011_p3_4_server_numbers_truth.sql'),
    'utf8'
  );
  assert(mig.includes('get_branch_day_summary'), 'Migration defines get_branch_day_summary RPC');
  assert(mig.includes('get_restaurant_analytics'), 'Migration defines get_restaurant_analytics RPC');
  assert(mig.includes('earnings_breakdown') && mig.includes('First 30 days: 0%'), 'Migration emits server earnings_breakdown with commission reason');
  assert(mig.includes('restaurant_rating_aggregates') && mig.includes('HAVING COUNT(*) >= 3'), 'Migration uses restaurant_rating_aggregates and real aspects >= 3');
  assert(mig.includes('in_progress_orders_count'), 'Day summary exposes in_progress_orders_count');

  // 7. AnalyticsPanel delegates to ServerAnalyticsPanel
  const analyticsSrc = fs.readFileSync(path.join(process.cwd(), 'components/restaurant/AnalyticsPanel.tsx'), 'utf8');
  const serverAnalyticsSrc = fs.readFileSync(path.join(process.cwd(), 'components/restaurant/analytics/ServerAnalyticsSection.tsx'), 'utf8');
  assert(analyticsSrc.includes('ServerAnalyticsPanel'), 'AnalyticsPanel delegates to ServerAnalyticsPanel');
  assert(serverAnalyticsSrc.includes('getRestaurantAnalytics'), 'ServerAnalyticsPanel calls get_restaurant_analytics RPC');

  return { passed, failed };
}
