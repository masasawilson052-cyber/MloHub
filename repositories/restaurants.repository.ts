import { log } from '../lib/log';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { Restaurant, RestaurantLaunchReadiness } from '../types/domain';

import { isCustomerVisibleRestaurant, RestaurantQueriesRepository } from './restaurants/queries.repository';
import { RestaurantLaunchRepository } from './restaurants/launch.repository';

export { isCustomerVisibleRestaurant };

export class RestaurantRepository {
  private static mapRowToRestaurant = RestaurantQueriesRepository.mapRowToRestaurant;
  public static list = RestaurantQueriesRepository.list;
  public static listBookable = RestaurantQueriesRepository.listBookable;

  public static async updateRestaurantResilient(
    id: string,
    payload: Record<string, any>
  ): Promise<void> {
    let currentPayload = { ...payload };

    while (Object.keys(currentPayload).length > 0) {
      const { error } = await supabase.from('restaurants').update(currentPayload).eq('id', id);
      if (!error) return;

      const msg = error.message || '';
      const match =
        msg.match(/Could not find the '([^']+)' column of 'restaurants'/i) ||
        msg.match(/column "?([^"'\s]+)"? of relation "restaurants" does not exist/i);

      if (match && match[1] && match[1] in currentPayload) {
        log.warn(`[RestaurantRepository] Column '${match[1]}' not in schema cache, retrying without it.`);
        delete currentPayload[match[1]];
        continue;
      }

      // If specific column error couldn't be parsed, immediately fall back to universal core columns
      log.warn('[RestaurantRepository] General schema fallback on restaurants table:', msg);
      const isSuspendingOrArchiving =
        payload.verification_status === 'SUSPENDED' ||
        payload.launch_status === 'SUSPENDED' ||
        payload.is_open === false;

      const coreFallback: Record<string, any> = {
        is_open: !isSuspendingOrArchiving,
        verification_status: isSuspendingOrArchiving ? 'SUSPENDED' : 'VERIFIED',
        updated_at: new Date().toISOString(),
      };

      const { error: coreErr } = await supabase.from('restaurants').update(coreFallback).eq('id', id);
      if (coreErr) {
        throw new Error(`Secure restaurant action failed: ${coreErr.message}`);
      }
      return;
    }
  }

  /**
   * Archive restaurant authoritatively (non-destructive delisting)
   */
  public static async archiveRestaurant(id: string, reason: string = 'Archived by administrator'): Promise<void> {
    if (!isSupabaseConfigured()) return;

    const cleanReason = reason.trim() || 'Administrative archiving';
    const { error } = await supabase.rpc('archive_restaurant_secure', {
      p_restaurant_id: id,
      p_archive_reason: cleanReason,
    });

    if (error) {
      if (error.message.includes('schema cache') || error.message.includes('Could not find')) {
        await this.updateRestaurantResilient(id, {
          is_published: false,
          is_open: false,
          archived_at: new Date().toISOString(),
          archive_reason: cleanReason,
          launch_status: 'SUSPENDED',
          verification_status: 'SUSPENDED',
          updated_at: new Date().toISOString(),
        });
        return;
      }
      throw new Error(`Secure restaurant action failed: ${error.message}`);
    }
  }

  /**
   * Unarchive / reinstate restaurant authoritatively
   */
  public static async unarchiveRestaurant(id: string, reason: string = 'Reinstated by administrator'): Promise<void> {
    if (!isSupabaseConfigured()) return;

    const { error } = await supabase.rpc('unarchive_restaurant_secure', {
      p_restaurant_id: id,
      p_reason: reason.trim(),
    });

    if (error) {
      if (error.message.includes('schema cache') || error.message.includes('Could not find')) {
        await this.updateRestaurantResilient(id, {
          archived_at: null,
          archive_reason: null,
          is_open: true,
          verification_status: 'VERIFIED',
          updated_at: new Date().toISOString(),
        });
        return;
      }
      throw new Error(`Secure restaurant action failed: ${error.message}`);
    }
  }

  /**
   * @deprecated Physical deletion is disabled for financial/order integrity. Calls archiveRestaurant.
   */
  public static async deleteRestaurant(id: string): Promise<void> {
    await this.archiveRestaurant(id, 'Delisted via admin console');
  }

  /**
   * Get single restaurant by ID
   */
  public static async getById(id: string): Promise<Restaurant | null> {
    if (!isSupabaseConfigured()) return null;

    const { data, error } = await supabase
      .from('restaurants')
      .select('*')
      .eq('id', id)
      .maybeSingle();

    if (error) {
      log.error(`RestaurantRepository.getById(${id}) error:`, error.message);
      throw new Error(`Failed to find restaurant: ${error.message}`);
    }

    return data ? this.mapRowToRestaurant(data) : null;
  }

  /**
   * Get single restaurant by slug
   */
  public static async getBySlug(slug: string): Promise<Restaurant | null> {
    if (!isSupabaseConfigured()) return null;

    const { data, error } = await supabase
      .from('restaurants')
      .select('*')
      .eq('slug', slug)
      .maybeSingle();

    if (error) {
      log.error(`RestaurantRepository.getBySlug(${slug}) error:`, error.message);
      throw new Error(`Failed to find restaurant: ${error.message}`);
    }

    return data ? this.mapRowToRestaurant(data) : null;
  }

  /**
   * Create new restaurant record in PostgreSQL
   */
  public static async create(restaurant: Partial<Restaurant>): Promise<Restaurant> {
    if (!isSupabaseConfigured()) {
      throw new Error('Supabase client is not configured.');
    }

    const id = restaurant.id || `rest-${Date.now()}`;
    const slug = restaurant.slug || restaurant.name?.toLowerCase().replace(/[^a-z0-9]+/g, '-') || id;

    const row = {
      id,
      owner_id: restaurant.ownerId,
      name: restaurant.name,
      slug,
      cuisine: restaurant.cuisine || 'Local',
      description: restaurant.description,
      seller_tier: restaurant.sellerTier || 'BASIC_SELLER',
      rating: restaurant.rating && restaurant.rating >= 1 ? restaurant.rating : null,
      reviews_count: restaurant.reviewsCount ?? 0,
      min_price_tzs: restaurant.minPriceTzs && restaurant.minPriceTzs > 0 ? restaurant.minPriceTzs : null,
      max_price_tzs: restaurant.maxPriceTzs && restaurant.maxPriceTzs > 0 ? restaurant.maxPriceTzs : null,
      address: restaurant.address ?? '',
      neighborhood: restaurant.neighborhood?.trim() || null,
      region_city: restaurant.regionCity ?? '',
      estimated_prep_time_minutes:
        restaurant.estimatedPrepTimeMinutes && restaurant.estimatedPrepTimeMinutes > 0
          ? restaurant.estimatedPrepTimeMinutes
          : null,
      is_open: restaurant.isOpen ?? false,
      is_verified: restaurant.isVerified ?? false,
      verification_status: restaurant.verificationStatus || 'PENDING_VERIFICATION',
      tin_number: restaurant.tinNumber,
      business_license_number: restaurant.businessLicenseNumber,
      payout_phone_number: restaurant.payoutPhoneNumber,
      payout_provider: restaurant.payoutProvider,
      opening_hours: restaurant.openingHours ?? '',
      closing_hours: restaurant.closingHours ?? '',
      logo_url: restaurant.logoUrl,
      cover_image_url: restaurant.coverImageUrl,
      cover_card_url: restaurant.coverCardUrl,
      food_spot_photos: restaurant.foodSpotPhotos || [],
      specialty: restaurant.specialty,
      specialist_badge: restaurant.specialistBadge,
      specialist_category: restaurant.specialistCategory,
      emoji: restaurant.emoji || '🍲',
      tags: restaurant.tags || [],
      lat: restaurant.lat,
      lng: restaurant.lng,
      supports_order_ahead: restaurant.supportsOrderAhead ?? false,
      updated_at: new Date().toISOString(),
    };

    const { data, error } = await supabase
      .from('restaurants')
      .insert(row)
      .select()
      .single();

    if (error) {
      log.error('RestaurantRepository.create error:', error.message);
      throw new Error(`Failed to create restaurant: ${error.message}`);
    }

    return this.mapRowToRestaurant(data);
  }

  /**
   * Update restaurant
   */
  public static async update(id: string, updates: Partial<Restaurant>): Promise<Restaurant> {
    if (!isSupabaseConfigured()) {
      throw new Error('Supabase client is not configured.');
    }

    const rowUpdates: any = {
      updated_at: new Date().toISOString(),
    };

    if (updates.name !== undefined) rowUpdates.name = updates.name;
    if (updates.cuisine !== undefined) rowUpdates.cuisine = updates.cuisine;
    if (updates.description !== undefined) rowUpdates.description = updates.description;
    if (updates.address !== undefined) rowUpdates.address = updates.address;
    if (updates.neighborhood !== undefined) rowUpdates.neighborhood = updates.neighborhood;
    if (updates.regionCity !== undefined) rowUpdates.region_city = updates.regionCity;
    if (updates.tinNumber !== undefined) rowUpdates.tin_number = updates.tinNumber;
    if (updates.businessLicenseNumber !== undefined) rowUpdates.business_license_number = updates.businessLicenseNumber;
    if (updates.isOpen !== undefined) rowUpdates.is_open = updates.isOpen;
    if (updates.isVerified !== undefined) rowUpdates.is_verified = updates.isVerified;
    if (updates.verificationStatus !== undefined) rowUpdates.verification_status = updates.verificationStatus;
    if (updates.sellerTier !== undefined) rowUpdates.seller_tier = updates.sellerTier;
    if (updates.coverImageUrl !== undefined) rowUpdates.cover_image_url = updates.coverImageUrl;
    if (updates.coverCardUrl !== undefined) rowUpdates.cover_card_url = updates.coverCardUrl;
    if (updates.logoUrl !== undefined) rowUpdates.logo_url = updates.logoUrl;
    if (updates.foodSpotPhotos !== undefined) rowUpdates.food_spot_photos = updates.foodSpotPhotos;
    if (updates.openingHours !== undefined) rowUpdates.opening_hours = updates.openingHours;
    if (updates.closingHours !== undefined) rowUpdates.closing_hours = updates.closingHours;
    if (updates.phone !== undefined) rowUpdates.payout_phone_number = updates.phone;
    if (updates.payoutPhoneNumber !== undefined) rowUpdates.payout_phone_number = updates.payoutPhoneNumber;
    if (updates.payoutProvider !== undefined) rowUpdates.payout_provider = updates.payoutProvider;
    if (updates.launchStatus !== undefined) rowUpdates.launch_status = updates.launchStatus;

    // Sensitive field change audit model (Step 18)
    const sensitiveKeys = ['payoutPhoneNumber', 'payoutProvider', 'tinNumber', 'businessLicenseNumber', 'ownerId'] as const;
    const changedSensitive = sensitiveKeys.filter((k) => updates[k] !== undefined);
    if (changedSensitive.length > 0) {
      try {
        const { data: { user } } = await supabase.auth.getUser();
        await supabase.from('audit_logs').insert({
          action: 'RESTAURANT_SENSITIVE_FIELD_UPDATED',
          actor_user_id: user?.id || null,
          entity_type: 'restaurants',
          entity_id: id,
          metadata: {
            changed_fields: changedSensitive,
            updates: Object.fromEntries(changedSensitive.map((k) => [k, updates[k]])),
            timestamp: new Date().toISOString(),
          },
        });
      } catch (auditErr) {
        log.warn('[RestaurantRepository] Sensitive field audit logging notice:', auditErr);
      }
    }

    const { data, error } = await supabase
      .from('restaurants')
      .update(rowUpdates)
      .eq('id', id)
      .select()
      .single();

    if (error) {
      log.error(`RestaurantRepository.update(${id}) error:`, error.message);
      throw new Error(`Failed to update restaurant: ${error.message}`);
    }

    return this.mapRowToRestaurant(data);
  }

  /**
   * Suspend restaurant via server-side security definer RPC
   */
  public static async suspendRestaurant(restaurantId: string, reason: string): Promise<void> {
    if (!isSupabaseConfigured()) {
      throw new Error('Supabase client is not configured.');
    }

    const cleanReason = reason?.trim() || 'Administrative suspension';
    const { error } = await supabase.rpc('suspend_restaurant_secure', {
      p_restaurant_id: restaurantId,
      p_reason: cleanReason,
    });

    if (error) {
      if (error.message.includes('schema cache') || error.message.includes('Could not find')) {
        await this.updateRestaurantResilient(restaurantId, {
          is_open: false,
          is_published: false,
          launch_status: 'SUSPENDED',
          verification_status: 'SUSPENDED',
          updated_at: new Date().toISOString(),
        });
        return;
      }
      throw new Error(`Secure restaurant action failed: ${error.message}`);
    }
  }

  /**
   * Reactivate restaurant via server-side security definer RPC
   */
  public static async reactivateRestaurant(restaurantId: string): Promise<void> {
    if (!isSupabaseConfigured()) {
      throw new Error('Supabase client is not configured.');
    }

    const { error } = await supabase.rpc('reactivate_restaurant_secure', {
      p_restaurant_id: restaurantId,
    });

    if (error) {
      if (error.message.includes('schema cache') || error.message.includes('Could not find')) {
        await this.updateRestaurantResilient(restaurantId, {
          is_open: true,
          verification_status: 'VERIFIED',
          updated_at: new Date().toISOString(),
        });
        return;
      }
      throw new Error(`Secure restaurant action failed: ${error.message}`);
    }
  }

  /**
   * @deprecated Legacy manual restaurant verification is disabled. Review required verification documents and use the Gate A / Gate B workflow.
   */
  public static async verifyRestaurant(
    _restaurantId?: string,
    _tinNumber?: string,
    _businessLicenseNumber?: string,
    _reason?: string
  ): Promise<void> {
    throw new Error(
      'Legacy manual restaurant verification is disabled. Review required verification documents and use the Gate A / Gate B workflow.'
    );
  }

  /**
   * @deprecated Use `submitForLaunchReview` instead. Direct merchant self-publication is forbidden; Gate B launch review requires platform admin approval.
   * Submit restaurant for Gate B launch review via server-side security definer RPC.
   */

  public static publishRestaurant = RestaurantLaunchRepository.publishRestaurant;
  public static submitForLaunchReview = RestaurantLaunchRepository.submitForLaunchReview;
  public static calculateResilientLaunchReadiness = RestaurantLaunchRepository.calculateResilientLaunchReadiness;
  public static getLaunchReadiness = RestaurantLaunchRepository.getLaunchReadiness;
  public static approveLaunch = RestaurantLaunchRepository.approveLaunch;
  public static requestLaunchCorrections = RestaurantLaunchRepository.requestLaunchCorrections;
  public static unpublishRestaurant = RestaurantLaunchRepository.unpublishRestaurant;
}
