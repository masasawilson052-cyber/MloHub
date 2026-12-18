import { log } from '../lib/log';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { RestaurantBranch } from '../types/domain';

export class BranchRepository {
  private static mapRowToBranch(row: any): RestaurantBranch {
    return {
      id: row.id,
      restaurantId: row.restaurant_id,
      name: row.name,
      address: row.address,
      region: row.region ?? '',
      district: row.district,
      ward: row.ward,
      latitude: row.latitude ? Number(row.latitude) : undefined,
      longitude: row.longitude ? Number(row.longitude) : undefined,
      phone: row.phone,
      openingHours: row.opening_hours || {},
      isActive: row.is_active ?? true,
      operationalMode: row.operational_mode || 'OPEN',
      pauseReason: row.pause_reason || undefined,
      pausedUntil: row.paused_until || undefined,
      busyDelayMinutes: row.busy_delay_minutes ?? 0,
      busyUntil: row.busy_until || undefined,
      basePrepMinutes: row.base_prep_minutes ?? 25,
      minPrepMinutes: row.min_prep_minutes ?? 15,
      maxPrepMinutes: row.max_prep_minutes ?? 90,
      consecutiveMissedOrders: row.consecutive_missed_orders ?? 0,
      pricesConfirmedAt: row.prices_confirmed_at ?? null,
      createdAt: row.created_at || new Date().toISOString(),
      updatedAt: row.updated_at || new Date().toISOString(),
    };
  }

  public static async listByRestaurant(restaurantId: string): Promise<RestaurantBranch[]> {
    if (!isSupabaseConfigured()) return [];

    const { data, error } = await supabase
      .from('restaurant_branches')
      .select('*')
      .eq('restaurant_id', restaurantId)
      .eq('is_active', true)
      .order('name');

    if (error) {
      log.error(`BranchRepository.listByRestaurant(${restaurantId}) error:`, error.message);
      throw new Error(`Failed to list branches: ${error.message}`);
    }

    return (data || []).map(this.mapRowToBranch);
  }

  public static async getById(branchId: string): Promise<RestaurantBranch | null> {
    if (!isSupabaseConfigured()) return null;

    const { data, error } = await supabase
      .from('restaurant_branches')
      .select('*')
      .eq('id', branchId)
      .maybeSingle();

    if (error) {
      log.error(`BranchRepository.getById(${branchId}) error:`, error.message);
      throw new Error(`Failed to find branch: ${error.message}`);
    }

    return data ? this.mapRowToBranch(data) : null;
  }

  public static async create(branch: Partial<RestaurantBranch>): Promise<RestaurantBranch> {
    if (!isSupabaseConfigured()) {
      throw new Error('Supabase client is not configured.');
    }

    const row = {
      restaurant_id: branch.restaurantId,
      name: branch.name,
      address: branch.address,
      region: branch.region,
      district: branch.district,
      ward: branch.ward,
      latitude: branch.latitude,
      longitude: branch.longitude,
      phone: branch.phone,
      opening_hours: branch.openingHours || {},
      is_active: branch.isActive ?? true,
      updated_at: new Date().toISOString(),
    };

    const { data, error } = await supabase
      .from('restaurant_branches')
      .insert(row)
      .select()
      .single();

    if (error) {
      log.error('BranchRepository.create error:', error.message);
      throw new Error(`Failed to create branch: ${error.message}`);
    }

    return this.mapRowToBranch(data);
  }

  public static async update(branchId: string, updates: Partial<RestaurantBranch>): Promise<RestaurantBranch> {
    if (!isSupabaseConfigured()) {
      throw new Error('Supabase client is not configured.');
    }

    const payload: any = {
      updated_at: new Date().toISOString(),
    };
    if (updates.name !== undefined) payload.name = updates.name;
    if (updates.address !== undefined) payload.address = updates.address;
    if (updates.region !== undefined) payload.region = updates.region;
    if (updates.district !== undefined) payload.district = updates.district;
    if (updates.ward !== undefined) payload.ward = updates.ward;
    if (updates.phone !== undefined) payload.phone = updates.phone;
    if (updates.latitude !== undefined) payload.latitude = updates.latitude;
    if (updates.longitude !== undefined) payload.longitude = updates.longitude;
    if (updates.openingHours !== undefined) payload.opening_hours = updates.openingHours;
    if (updates.isActive !== undefined) payload.is_active = updates.isActive;

    const { data, error } = await supabase
      .from('restaurant_branches')
      .update(payload)
      .eq('id', branchId)
      .select()
      .single();

    if (error) {
      log.error(`BranchRepository.update(${branchId}) error:`, error.message);
      throw new Error(`Failed to update branch: ${error.message}`);
    }

    return this.mapRowToBranch(data);
  }

  /**
   * Records that an authorized member (MANAGE_MENU or admin) confirmed today's branch prices.
   */
  public static async confirmBranchPrices(
    branchId: string
  ): Promise<{ success: boolean; branchId: string; pricesConfirmedAt: string }> {
    if (!isSupabaseConfigured()) {
      throw new Error('Supabase client is not configured.');
    }

    const { data, error } = await supabase.rpc('confirm_branch_prices_secure', {
      p_branch_id: branchId,
    });

    if (error) {
      log.error(`BranchRepository.confirmBranchPrices(${branchId}) error:`, error.message);
      throw new Error(`Failed to confirm branch prices: ${error.message}`);
    }

    return {
      success: data?.success ?? true,
      branchId: data?.branch_id ?? branchId,
      pricesConfirmedAt: data?.prices_confirmed_at ?? new Date().toISOString(),
    };
  }

  /**
   * Computes the branch's next opening timestamp in Africa/Dar_es_Salaam
   * so "Sold out today" items return automatically tomorrow.
   */
  public static async getNextOpeningTime(branchId: string): Promise<string> {
    if (!isSupabaseConfigured()) {
      const tomorrow = new Date(Date.now() + 24 * 3600 * 1000);
      return tomorrow.toISOString();
    }

    const { data, error } = await supabase.rpc('get_branch_next_opening_time', {
      p_branch_id: branchId,
    });

    if (error || !data) {
      log.warn(`BranchRepository.getNextOpeningTime(${branchId}) fallback:`, error?.message);
      const tomorrow = new Date(Date.now() + 24 * 3600 * 1000);
      return tomorrow.toISOString();
    }

    return String(data);
  }

  /**
   * Fetches latest prices_confirmed_at across active branches for each restaurant (for Admin view).
   */
  public static async getLatestPricesConfirmedByRestaurant(): Promise<Record<string, string | null>> {
    if (!isSupabaseConfigured()) return {};

    const { data, error } = await supabase
      .from('restaurant_branches')
      .select('restaurant_id, prices_confirmed_at')
      .eq('is_active', true);

    if (error) {
      log.warn('BranchRepository.getLatestPricesConfirmedByRestaurant error:', error.message);
      return {};
    }

    const latestByRest: Record<string, string | null> = {};
    for (const row of data || []) {
      const rid = row.restaurant_id as string;
      const ts = (row.prices_confirmed_at as string | null) ?? null;
      if (!(rid in latestByRest)) {
        latestByRest[rid] = ts;
      } else if (ts && (!latestByRest[rid] || new Date(ts).getTime() > new Date(latestByRest[rid]!).getTime())) {
        latestByRest[rid] = ts;
      }
    }
    return latestByRest;
  }
}
