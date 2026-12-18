import { log } from '../../lib/log';
import { supabase, isSupabaseConfigured } from '../../lib/supabase';
import {
  MenuCategory,
  MenuItem,
  BranchMenuItem,
  ItemStockStatus,
  MenuModifierGroup,
  MenuModifierOption,
  TodayItemAvailabilityPublic,
  TodayItemAvailabilityStaff,
} from '../../types/domain';


const BRANCH_MENU_ITEMS_PUBLIC_COLUMNS =
  'id, branch_id, menu_item_id, price_tzs, is_available, stock_status, operational_status, unavailable_until, unavailable_reason, daypart_start, daypart_end, last_price_verified_at, last_availability_verified_at, updated_at';


export class BranchMenuRepository {
  public static async setBranchPrice(branchId: string, menuItemId: string, priceTzs: number): Promise<void> {
    await BranchMenuRepository.updateBranchItemPriceSecure(branchId, menuItemId, priceTzs);
  }

  public static async listBranchPrices(branchId: string): Promise<{ branchId: string; menuItemId: string; priceTzs: number }[]> {
    if (!isSupabaseConfigured()) return [];

    const { data, error } = await supabase
      .from('branch_menu_items')
      .select('branch_id, menu_item_id, price_tzs')
      .eq('branch_id', branchId);

    if (error) {
      log.error(`MenuRepository.listBranchPrices error:`, error.message);
      throw new Error(`Failed to list branch prices: ${error.message}`);
    }

    return (data || []).map((row: any) => ({
      branchId: row.branch_id,
      menuItemId: row.menu_item_id,
      priceTzs: row.price_tzs,
    }));
  }

  /**
   * Securely updates a menu item's base price via MANAGE_MENU audited RPC.
   * Refuses >50% changes unless confirmLargeChange is true; syncs single-branch override.
   */
  public static async updateItemBasePriceSecure(
    menuItemId: string,
    priceTzs: number,
    confirmLargeChange = false
  ): Promise<{
    success: boolean;
    previousPriceTzs: number;
    priceTzs: number;
    syncedSingleBranch: boolean;
  }> {
    if (!isSupabaseConfigured()) {
      throw new Error('Supabase client is not configured.');
    }

    const rounded = Math.round(priceTzs);
    if (!Number.isSafeInteger(rounded) || rounded <= 0) {
      throw new Error('Price must be a positive whole number of TZS.');
    }

    const { data, error } = await supabase.rpc('update_menu_item_base_price_secure', {
      p_menu_item_id: menuItemId,
      p_price_tzs: rounded,
      p_confirm_large_change: Boolean(confirmLargeChange),
    });

    if (error) {
      log.error(`MenuRepository.updateItemBasePriceSecure(${menuItemId}) error:`, error.message);
      throw new Error(error.message);
    }

    return {
      success: data?.success ?? true,
      previousPriceTzs: Number(data?.previous_price_tzs ?? 0),
      priceTzs: Number(data?.price_tzs ?? rounded),
      syncedSingleBranch: Boolean(data?.synced_single_branch),
    };
  }

  public static async verifyPrice(id: string, newPriceTzs: number, _verifiedBy: string): Promise<MenuItem> {
    await this.updateItemBasePriceSecure(id, newPriceTzs, true);
    const { MenuRepository } = await import('../menus.repository');
    const updated = await MenuRepository.getItemById(id);
    if (!updated) {
      throw new Error('Menu item not found after price verification.');
    }
    return updated;
  }

  /**
   * Sets operational availability for a specific item at a specific branch via secure RPC.
   */
  public static async setItemOperationalAvailability(
    branchId: string,
    menuItemId: string,
    status: ItemStockStatus,
    unavailableUntil?: string | null,
    reason?: string | null
  ): Promise<{ success: boolean; operationalStatus: ItemStockStatus; isAvailable: boolean }> {
    if (!isSupabaseConfigured()) {
      throw new Error('Supabase client is not configured.');
    }

    const { data, error } = await supabase.rpc('set_item_operational_availability_secure', {
      p_branch_id: branchId,
      p_menu_item_id: menuItemId,
      p_status: status,
      p_unavailable_until: unavailableUntil || null,
      p_reason: reason || null,
    });

    if (error) {
      log.error(`MenuRepository.setItemOperationalAvailability error:`, error.message);
      throw new Error(`Failed to update item availability: ${error.message}`);
    }

    return {
      success: data?.success ?? true,
      operationalStatus: data?.operational_status ?? status,
      isAvailable: data?.is_available ?? (status === 'IN_STOCK'),
    };
  }

  /**
   * Bulk updates operational availability for multiple items at a branch.
   */
  public static async bulkSetItemsOperationalAvailability(
    branchId: string,
    menuItemIds: string[],
    status: ItemStockStatus,
    unavailableUntil?: string | null,
    reason?: string | null
  ): Promise<{ success: boolean; updatedCount: number }> {
    if (!isSupabaseConfigured()) {
      throw new Error('Supabase client is not configured.');
    }

    const { data, error } = await supabase.rpc('bulk_set_items_availability_secure', {
      p_branch_id: branchId,
      p_menu_item_ids: menuItemIds,
      p_status: status,
      p_unavailable_until: unavailableUntil || null,
      p_reason: reason || null,
    });

    if (error) {
      log.error(`MenuRepository.bulkSetItemsOperationalAvailability error:`, error.message);
      throw new Error(`Failed to bulk update items availability: ${error.message}`);
    }

    return {
      success: data?.success ?? true,
      updatedCount: data?.updated_count ?? menuItemIds.length,
    };
  }

  /**
   * Retrieves branch-specific menu item overrides including operational stock status and dayparts.
   * Explicitly excludes daily_limit (staff load limits via getTodayItemAvailability RPC).
   */
  public static async getBranchMenuItems(branchId: string): Promise<BranchMenuItem[]> {
    if (!isSupabaseConfigured()) return [];

    const { data, error } = await supabase
      .from('branch_menu_items')
      .select(BRANCH_MENU_ITEMS_PUBLIC_COLUMNS)
      .eq('branch_id', branchId);

    if (error) {
      log.error(`MenuRepository.getBranchMenuItems(${branchId}) error:`, error.message);
      throw new Error(`Failed to load branch menu items: ${error.message}`);
    }

    return (data || []).map((row: any) => ({
      id: row.id,
      branchId: row.branch_id,
      menuItemId: row.menu_item_id,
      price: row.price_tzs || 0,
      isAvailable: row.is_available ?? true,
      stockStatus: row.stock_status || (row.is_available ? 'IN_STOCK' : 'OUT_OF_STOCK'),
      operationalStatus: row.operational_status,
      unavailableUntil: row.unavailable_until,
      unavailableReason: row.unavailable_reason,
      dailyLimit: null,
      daypartStart: row.daypart_start,
      daypartEnd: row.daypart_end,
      lastPriceVerifiedAt: row.last_price_verified_at,
      lastAvailabilityVerifiedAt: row.last_availability_verified_at,
      updatedAt: row.updated_at,
    }));
  }

  /**
   * Securely updates a branch dish price via MANAGE_MENU RPC with an audit row in menu_verifications.
   * For single-branch restaurants, also syncs menu_items.price_tzs server-side.
   */
  public static async updateBranchItemPriceSecure(
    branchId: string,
    menuItemId: string,
    priceTzs: number
  ): Promise<{
    success: boolean;
    previousPriceTzs: number;
    priceTzs: number;
    syncedBaseMenuItem: boolean;
  }> {
    if (!isSupabaseConfigured()) {
      throw new Error('Supabase client is not configured.');
    }

    const { data, error } = await supabase.rpc('update_branch_item_price_secure', {
      p_branch_id: branchId,
      p_menu_item_id: menuItemId,
      p_price_tzs: Math.round(priceTzs),
    });

    if (error) {
      log.error('BranchMenuRepository.updateBranchItemPriceSecure error:', error.message);
      throw new Error(`Failed to update item price: ${error.message}`);
    }

    return {
      success: data?.success ?? true,
      previousPriceTzs: Number(data?.previous_price_tzs ?? 0),
      priceTzs: Number(data?.price_tzs ?? priceTzs),
      syncedBaseMenuItem: Boolean(data?.synced_base_menu_item),
    };
  }

  /**
   * Bulk-sets per-dish daily portion limits (null clears limit) for a branch.
   */
  public static async setBranchItemsDailyLimits(
    branchId: string,
    limits: { menuItemId: string; dailyLimit: number | null }[]
  ): Promise<{ success: boolean; updatedCount: number }> {
    if (!isSupabaseConfigured()) {
      throw new Error('Supabase client is not configured.');
    }
    if (!limits || limits.length === 0) {
      return { success: true, updatedCount: 0 };
    }

    const payload = limits.map((entry) => ({
      menu_item_id: entry.menuItemId,
      daily_limit: entry.dailyLimit,
    }));

    const { data, error } = await supabase.rpc('set_branch_items_daily_limits_secure', {
      p_branch_id: branchId,
      p_limits: payload,
    });

    if (error) {
      log.error('MenuRepository.setBranchItemsDailyLimits error:', error.message);
      throw new Error(`Failed to save daily portion limits: ${error.message}`);
    }

    return {
      success: data?.success ?? true,
      updatedCount: Number(data?.updated_count ?? limits.length),
    };
  }

  /**
   * Public customer-safe availability: exposes NO sales counts or daily limits,
   * and only returns remainingToday when <= 3 (NULL otherwise).
   */
  public static async getTodayItemAvailabilityPublic(
    branchId: string
  ): Promise<TodayItemAvailabilityPublic[]> {
    if (!isSupabaseConfigured()) return [];

    const { data, error } = await supabase.rpc('get_today_item_availability_public', {
      p_branch_id: branchId,
    });

    if (error) {
      log.warn(`MenuRepository.getTodayItemAvailabilityPublic(${branchId}) warning:`, error.message);
      return [];
    }

    return (data || []).map((row: any) => ({
      menuItemId: row.menu_item_id,
      isSoldOutToday: Boolean(row.is_sold_out_today),
      remainingToday: row.remaining_today === null || row.remaining_today === undefined
        ? null
        : Number(row.remaining_today),
    }));
  }

  /**
   * Staff/admin availability including soldToday and dailyLimit.
   * Requires MANAGE_MENU, VIEW_ORDERS, or platform admin role.
   */
  public static async getTodayItemAvailability(
    branchId: string
  ): Promise<TodayItemAvailabilityStaff[]> {
    if (!isSupabaseConfigured()) return [];

    const { data, error } = await supabase.rpc('get_today_item_availability', {
      p_branch_id: branchId,
    });

    if (error) {
      log.warn(`MenuRepository.getTodayItemAvailability(${branchId}) warning:`, error.message);
      return [];
    }

    return (data || []).map((row: any) => ({
      menuItemId: row.menu_item_id,
      dailyLimit: row.daily_limit === null || row.daily_limit === undefined ? null : Number(row.daily_limit),
      soldToday: Number(row.sold_today ?? 0),
      remainingToday: row.remaining_today === null || row.remaining_today === undefined
        ? null
        : Number(row.remaining_today),
      isSoldOutToday: Boolean(row.is_sold_out_today),
      isTemporarilySoldOut: Boolean(row.is_temporarily_sold_out),
      unavailableUntil: row.unavailable_until ?? null,
    }));
  }

  private static fallbackModifiers: Map<string, MenuModifierGroup[]> = new Map();

  /**
   * Retrieves modifier groups and options for a specific menu item.
   */
}
