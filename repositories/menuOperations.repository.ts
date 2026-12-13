import { supabase, isSupabaseConfigured } from '../lib/supabase';

export type SoldOutDurationMode = 'AVAILABLE' | 'ONE_HOUR' | 'TODAY_ONLY' | 'INDEFINITE';

export interface BranchScheduleOverride {
  id: string;
  branchId: string;
  overrideDate: string;
  label: string;
  isClosed: boolean;
  openTime?: string | null;
  closeTime?: string | null;
}

export class MenuOperationsRepository {
  public static async setItemSoldOutWithDuration(
    branchId: string,
    menuItemId: string,
    mode: SoldOutDurationMode
  ): Promise<{ success: boolean; isAvailable: boolean; soldOutUntil: string | null }> {
    if (!isSupabaseConfigured()) return { success: true, isAvailable: mode === 'AVAILABLE', soldOutUntil: null };
    const { data, error } = await supabase.rpc('set_item_sold_out_with_duration_secure', {
      p_branch_id: branchId,
      p_menu_item_id: menuItemId,
      p_mode: mode,
    });
    if (error) throw new Error(error.message || 'Failed to update item availability');
    return {
      success: Boolean(data?.success),
      isAvailable: Boolean(data?.is_available),
      soldOutUntil: data?.sold_out_until ?? null,
    };
  }

  public static async setModifierOptionSoldOut(
    optionId: string,
    branchId: string,
    mode: SoldOutDurationMode
  ): Promise<{ success: boolean; isAvailable: boolean; soldOutUntil: string | null }> {
    if (!isSupabaseConfigured()) return { success: true, isAvailable: mode === 'AVAILABLE', soldOutUntil: null };
    const { data, error } = await supabase.rpc('set_modifier_option_sold_out_secure', {
      p_option_id: optionId,
      p_branch_id: branchId,
      p_mode: mode,
    });
    if (error) throw new Error(error.message || 'Failed to update option availability');
    return {
      success: Boolean(data?.success),
      isAvailable: Boolean(data?.is_available),
      soldOutUntil: data?.sold_out_until ?? null,
    };
  }

  public static async bulkUpdateMenuPricesAudited(
    branchId: string,
    changes: { menuItemId: string; newPriceTzs: number }[]
  ): Promise<{ success: boolean; updatedCount: number }> {
    if (!isSupabaseConfigured()) return { success: true, updatedCount: changes.length };
    const payload = changes.map((c) => ({
      menu_item_id: c.menuItemId,
      new_price_tzs: Math.round(c.newPriceTzs),
    }));
    const { data, error } = await supabase.rpc('bulk_update_menu_prices_audited_secure', {
      p_branch_id: branchId,
      p_changes: payload,
    });
    if (error) throw new Error(error.message || 'Failed to update menu prices');
    return { success: Boolean(data?.success), updatedCount: Number(data?.updated_count ?? changes.length) };
  }

  public static async bulkMoveMenuItemsCategory(
    restaurantId: string,
    itemIds: string[],
    targetCategoryId: string
  ): Promise<{ success: boolean; movedCount: number }> {
    if (!isSupabaseConfigured()) return { success: true, movedCount: itemIds.length };
    const { data, error } = await supabase.rpc('bulk_move_menu_items_category_secure', {
      p_restaurant_id: restaurantId,
      p_item_ids: itemIds,
      p_target_category_id: targetCategoryId,
    });
    if (error) throw new Error(error.message || 'Failed to move items');
    return { success: Boolean(data?.success), movedCount: Number(data?.moved_count ?? itemIds.length) };
  }

  public static async duplicateMenuItem(menuItemId: string): Promise<{ success: boolean; newMenuItemId: string }> {
    if (!isSupabaseConfigured()) return { success: true, newMenuItemId: `copy_${Date.now()}` };
    const { data, error } = await supabase.rpc('duplicate_menu_item_secure', {
      p_menu_item_id: menuItemId,
    });
    if (error) throw new Error(error.message || 'Failed to duplicate dish');
    return { success: Boolean(data?.success), newMenuItemId: String(data?.new_menu_item_id || '') };
  }

  public static async reorderMenuEntities(
    restaurantId: string,
    entityType: 'CATEGORY' | 'ITEM',
    orderedIds: string[]
  ): Promise<{ success: boolean }> {
    if (!isSupabaseConfigured()) return { success: true };
    const { data, error } = await supabase.rpc('reorder_menu_entities_secure', {
      p_restaurant_id: restaurantId,
      p_entity_type: entityType,
      p_ordered_ids: orderedIds,
    });
    if (error) throw new Error(error.message || 'Failed to reorder menu');
    return { success: Boolean(data?.success) };
  }

  public static async listBranchScheduleOverrides(branchId: string): Promise<BranchScheduleOverride[]> {
    if (!isSupabaseConfigured()) return [];
    const { data, error } = await supabase
      .from('branch_schedule_overrides')
      .select('id, branch_id, override_date, note_internal, reason_code, is_closed, opens_at, closes_at')
      .eq('branch_id', branchId)
      .order('override_date', { ascending: true });
    if (error || !data) return [];
    return data.map((r: any) => ({
      id: String(r.id),
      branchId: String(r.branch_id),
      overrideDate: String(r.override_date),
      label: String(r.note_internal || r.reason_code || ''),
      isClosed: Boolean(r.is_closed),
      openTime: r.opens_at ?? null,
      closeTime: r.closes_at ?? null,
    }));
  }

  public static async upsertBranchScheduleOverride(params: {
    branchId: string;
    overrideDate: string;
    label: string;
    isClosed: boolean;
    openTime?: string | null;
    closeTime?: string | null;
  }): Promise<{ success: boolean; id: string }> {
    if (!isSupabaseConfigured()) return { success: true, id: `ovr_${Date.now()}` };
    const { data, error } = await supabase.rpc('upsert_branch_schedule_override_secure', {
      p_branch_id: params.branchId,
      p_override_date: params.overrideDate,
      p_label: params.label,
      p_is_closed: params.isClosed,
      p_open_time: params.openTime || null,
      p_close_time: params.closeTime || null,
    });
    if (error) throw new Error(error.message || 'Failed to save schedule override');
    return { success: Boolean(data?.success), id: String(data?.id || '') };
  }

  public static async deleteBranchScheduleOverride(overrideId: string): Promise<{ success: boolean }> {
    if (!isSupabaseConfigured()) return { success: true };
    const { data, error } = await supabase.rpc('delete_branch_schedule_override_secure', {
      p_override_id: overrideId,
    });
    if (error) throw new Error(error.message || 'Failed to delete schedule override');
    return { success: Boolean(data?.success) };
  }
}
