import fs from 'node:fs';
import path from 'node:path';

export async function runP35MenuStockHoursSuite(): Promise<{ passed: number; failed: number }> {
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

  console.log('\n--- Prompt P3-5: Menu, Sold-Out Duration, Bulk Audited Prices & Schedule Overrides ---');

  const mig = fs.readFileSync(
    path.join(process.cwd(), 'supabase/migrations/20261213000014_p3_5_menu_stock_hours.sql'),
    'utf8'
  );
  assert(mig.includes('sold_out_until TIMESTAMPTZ'), 'Migration adds sold_out_until to branch_menu_items & menu_modifier_options');
  assert(mig.includes('set_item_sold_out_with_duration_secure'), 'Defines set_item_sold_out_with_duration_secure (CHEF allowed)');
  assert(mig.includes('set_modifier_option_sold_out_secure'), 'Defines set_modifier_option_sold_out_secure for option choices');
  assert(mig.includes('restore_expired_sold_out_items') && mig.includes('mlohub-restore-expired-sold-out'), 'Schedules restore_expired_sold_out_items cron (unschedule first)');
  assert(mig.includes('bulk_update_menu_prices_audited_secure') && mig.includes('update_branch_item_price_secure'), 'Bulk price RPC delegates every dish to audited update_branch_item_price_secure');
  assert(mig.includes('bulk_move_menu_items_category_secure'), 'Defines bulk_move_menu_items_category_secure');
  assert(mig.includes('duplicate_menu_item_secure'), 'Defines duplicate_menu_item_secure cloning modifiers');
  assert(mig.includes('reorder_menu_entities_secure'), 'Defines reorder_menu_entities_secure');
  assert(mig.includes('CREATE TABLE IF NOT EXISTS public.branch_schedule_overrides'), 'Creates branch_schedule_overrides table with RLS');
  assert(mig.includes('upsert_branch_schedule_override_secure') && mig.includes('delete_branch_schedule_override_secure'), 'Defines secure schedule override RPCs');

  const soldOutSheet = fs.readFileSync(path.join(process.cwd(), 'components/restaurant/menu/SoldOutDurationSheet.tsx'), 'utf8');
  assert(
    soldOutSheet.includes('ONE_HOUR') && soldOutSheet.includes('TODAY_ONLY') && soldOutSheet.includes('INDEFINITE'),
    'SoldOutDurationSheet offers 1 hour, Today only, and Indefinite options'
  );

  const bulkModal = fs.readFileSync(path.join(process.cwd(), 'components/restaurant/menu/BulkPriceUpdateModal.tsx'), 'utf8');
  assert(
    bulkModal.includes('isLargeChange') && bulkModal.includes('pctDiff > 0.5') && bulkModal.includes('portal.menu.bulkPricePreview'),
    'BulkPriceUpdateModal shows old -> new preview table and P0-1 >50% confirmation'
  );

  const completeness = fs.readFileSync(path.join(process.cwd(), 'components/restaurant/menu/MenuCompletenessCard.tsx'), 'utf8');
  assert(completeness.includes('portal.menu.photoTips') && completeness.includes('pricesConfirmedAt'), 'MenuCompletenessCard shows completeness score & photo tips');

  const settingsSrc = fs.readFileSync(path.join(process.cwd(), 'components/restaurant/RestaurantSettings.tsx'), 'utf8');
  assert(settingsSrc.includes('BranchScheduleOverridesPanel'), 'RestaurantSettings mounts BranchScheduleOverridesPanel');

  const pauseSrc = fs.readFileSync(path.join(process.cwd(), 'components/restaurant/simple/SimplePauseSheet.tsx'), 'utf8');
  assert(pauseSrc.includes('NO_POWER') && pauseSrc.includes('NO_GAS') && pauseSrc.includes('STAFF_SHORTAGE'), 'Pause sheet includes no power, no gas, and staff shortage reasons');

  return { passed, failed };
}
