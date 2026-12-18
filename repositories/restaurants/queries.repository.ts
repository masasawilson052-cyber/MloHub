import { log } from '../../lib/log';
import { supabase, isSupabaseConfigured } from '../../lib/supabase';
import { Restaurant, RestaurantLaunchReadiness } from '../../types/domain';


export function isCustomerVisibleRestaurant(r: Restaurant): boolean {
  return r.isActive === true && r.isPublished === true && r.isVerified === true &&
    r.verificationStatus === 'VERIFIED' && (!r.launchStatus || r.launchStatus === 'PUBLISHED') &&
    !r.isSuspended && !r.archivedAt && !r.name.toUpperCase().startsWith('[DELETED]');
}

export class RestaurantQueriesRepository {
  /**
   * Map database row (snake_case) to domain Restaurant model (camelCase)
   */
  public static mapRowToRestaurant(row: any): Restaurant {
    return {
      id: row.id,
      ownerId: row.owner_id,
      name: row.name,
      slug: row.slug,
      cuisine: row.cuisine || '',
      description: row.description,
      sellerTier: row.seller_tier || 'BASIC_SELLER',
      rating: row.rating == null ? 0 : Number(row.rating),
      reviewsCount: row.reviews_count ?? 0,
      minPriceTzs: row.min_price_tzs ?? 0,
      maxPriceTzs: row.max_price_tzs ?? 0,
      address: row.address ?? '',
      neighborhood: row.neighborhood ?? '',
      regionCity: row.region_city ?? '',
      distanceKm: 0,
      estimatedPrepTimeMinutes: row.estimated_prep_time_minutes ?? 0,
      isOpen: row.is_open ?? false,
      isVerified: row.is_verified ?? false,
      isPublished: row.is_published ?? false,
      isActive: row.is_active === true,
      launchedAt: row.launched_at ?? undefined,
      newRestaurantFreeDays: row.new_restaurant_free_days ?? undefined,
      verificationStatus: row.verification_status || 'PENDING_VERIFICATION',
      launchStatus: row.launch_status || (row.is_published && row.is_verified ? 'PUBLISHED' : 'SETUP_REQUIRED'),
      tinNumber: row.tin_number,
      businessLicenseNumber: row.business_license_number,
      phone: '',
      payoutPhoneNumber: row.payout_phone_number,
      payoutProvider: row.payout_provider,
      openingHours: row.opening_hours ?? '',
      closingHours: row.closing_hours ?? '',
      logoUrl: row.logo_url,
      coverImageUrl: row.cover_image_url,
      coverCardUrl: row.cover_card_url,
      foodSpotPhotos: Array.isArray(row.food_spot_photos) ? row.food_spot_photos : (row.food_spot_photos ? [row.food_spot_photos] : []),
      specialty: row.specialty,
      specialistBadge: row.specialist_badge,
      specialistCategory: row.specialist_category,
      emoji: row.emoji || '🍲',
      tags: row.tags || [],
      lat: row.lat ? Number(row.lat) : undefined,
      lng: row.lng ? Number(row.lng) : undefined,
      supportsOrderAhead: row.supports_order_ahead ?? false,
      archivedAt: row.archived_at ?? null,
      archivedReason: row.archive_reason ?? row.archived_reason ?? null,
      isSuspended: row.verification_status === 'SUSPENDED' || row.is_suspended === true,
      suspensionReason: row.suspension_reason ?? row.archive_reason ?? row.archived_reason ?? null,
      kitchenVerified: row.kitchen_verified === true,
      kitchenVerifiedAt: row.kitchen_verified_at ?? null,
      approvedStorefrontUrl: row.approved_storefront_url ?? null,
      createdAt: row.created_at || new Date().toISOString(),
      updatedAt: row.updated_at || new Date().toISOString(),
    };
  }

  /**
   * List restaurants with optional filtering and search
   */
  public static async list(filters?: {
    cuisine?: string;
    neighborhood?: string;
    verifiedOnly?: boolean;
    publishedOnly?: boolean;
    search?: string;
    includeArchived?: boolean;
    customerVisibleOnly?: boolean;
  }): Promise<Restaurant[]> {
    if (!isSupabaseConfigured()) {
      return [];
    }

    let query = supabase.from('restaurants').select('*');

    if (filters?.customerVisibleOnly) {
      query = query
        .eq('is_active', true)
        .eq('is_published', true)
        .eq('is_verified', true)
        .eq('verification_status', 'VERIFIED')
        .eq('launch_status', 'PUBLISHED')
        .neq('verification_status', 'SUSPENDED')
        .neq('verification_status', 'REJECTED')
        .is('archived_at', null)
        .not('name', 'ilike', '[DELETED]%');
    } else {
      if (filters?.publishedOnly === true) {
        query = query.eq('is_published', true);
      }
      if (filters?.verifiedOnly) {
        query = query.eq('is_verified', true);
      }
      if (!filters?.includeArchived) {
        query = query.is('archived_at', null);
      }
    }

    if (filters?.neighborhood && filters.neighborhood !== 'All') {
      query = query.ilike('neighborhood', `%${filters.neighborhood}%`);
    }
    if (filters?.cuisine && filters.cuisine !== 'All') {
      query = query.ilike('cuisine', `%${filters.cuisine}%`);
    }
    if (filters?.search && filters.search.trim()) {
      const q = filters.search.trim();
      query = query.or(`name.ilike.%${q}%,cuisine.ilike.%${q}%,neighborhood.ilike.%${q}%,specialty.ilike.%${q}%`);
    }

    let { data, error } = await query.order('rating', { ascending: false });

    // Graceful backward-compatibility fallback if database hasn't executed migration yet
    if (error && (error.code === '42703' || String(error.message).includes('launch_status') || String(error.message).includes('archived_at'))) {
      log.warn('[RestaurantRepository] Schema column notice, falling back to core columns query:', error.message);
      let fallbackQuery = supabase.from('restaurants').select('*');
      if (filters?.customerVisibleOnly) {
        fallbackQuery = fallbackQuery
          .eq('is_active', true)
          .eq('is_published', true)
          .eq('is_verified', true)
          .eq('verification_status', 'VERIFIED')
          .neq('verification_status', 'SUSPENDED')
          .neq('verification_status', 'REJECTED')
          .not('name', 'ilike', '[DELETED]%');
      } else {
        if (filters?.publishedOnly === true) {
          fallbackQuery = fallbackQuery.eq('is_published', true);
        }
        if (filters?.verifiedOnly) {
          fallbackQuery = fallbackQuery.eq('is_verified', true);
        }
      }

      if (filters?.neighborhood && filters.neighborhood !== 'All') {
        fallbackQuery = fallbackQuery.ilike('neighborhood', `%${filters.neighborhood}%`);
      }
      if (filters?.cuisine && filters.cuisine !== 'All') {
        fallbackQuery = fallbackQuery.ilike('cuisine', `%${filters.cuisine}%`);
      }
      if (filters?.search && filters.search.trim()) {
        const q = filters.search.trim();
        fallbackQuery = fallbackQuery.or(`name.ilike.%${q}%,cuisine.ilike.%${q}%,neighborhood.ilike.%${q}%,specialty.ilike.%${q}%`);
      }

      const fallbackResult = await fallbackQuery.order('rating', { ascending: false });
      if (!fallbackResult.error) {
        data = fallbackResult.data;
        error = null;
      }
    }

    if (error) {
      log.error('RestaurantRepository.list error:', error.message);
      throw new Error(`Failed to load restaurants: ${error.message}`);
    }

    const mapped = (data || []).map(this.mapRowToRestaurant);

    if (filters?.customerVisibleOnly) {
      const visible = mapped.filter(isCustomerVisibleRestaurant);
      if (visible.length > 0) {
        try {
          const { data: badgeRows } = await supabase.rpc('get_public_new_restaurant_badges', {
            p_restaurant_ids: visible.map((v: any) => v.id),
          });
          if (Array.isArray(badgeRows)) {
            const byId = new Map(badgeRows.map((b: any) => [b.restaurant_id, b]));
            for (const r of visible) {
              const b = byId.get(r.id);
              if (b) {
                r.isNewOnMloHub = b.is_new === true;
                r.daysSinceLaunch = b.days_since_launch == null ? null : Number(b.days_since_launch);
              }
            }
          }
        } catch {
          // Graceful degradation if migration not yet applied
        }
      }
      return visible;
    }

    return mapped;
  }

  /**
   * List customer-visible restaurants that support table reservations (Phase 34)
   */
  public static async listBookable(filters?: {
    latitude?: number;
    longitude?: number;
    cityId?: string;
    serviceAreaId?: string;
  }): Promise<Restaurant[]> {
    if (!isSupabaseConfigured()) return [];

    try {
      let { data, error } = await supabase
        .from('restaurant_branches')
        .select('restaurant_id, restaurants!inner(*)')
        .eq('is_active', true)
        .eq('reservations_enabled', true)
        .eq('restaurants.is_active', true)
        .eq('restaurants.is_published', true)
        .neq('restaurants.verification_status', 'SUSPENDED')
        .neq('restaurants.verification_status', 'REJECTED')
        .is('restaurants.archived_at', null)
        .not('restaurants.name', 'ilike', '[DELETED]%');

      if (error && (error.code === '42703' || String(error.message).includes('archived_at'))) {
        const fallback = await supabase
          .from('restaurant_branches')
          .select('restaurant_id, restaurants!inner(*)')
          .eq('is_active', true)
          .eq('reservations_enabled', true)
          .eq('restaurants.is_active', true)
          .eq('restaurants.is_published', true)
          .neq('restaurants.verification_status', 'SUSPENDED')
          .neq('restaurants.verification_status', 'REJECTED')
          .not('restaurants.name', 'ilike', '[DELETED]%');
        if (!fallback.error) {
          data = fallback.data;
          error = null;
        }
      }

      if (error) {
        log.warn('RestaurantRepository.listBookable query notice:', error.message);
        return [];
      }

      const uniqueMap = new Map<string, any>();
      (data || []).forEach((row: any) => {
        if (row.restaurants && !uniqueMap.has(row.restaurants.id)) {
          uniqueMap.set(row.restaurants.id, row.restaurants);
        }
      });

      return Array.from(uniqueMap.values()).map(this.mapRowToRestaurant).filter(isCustomerVisibleRestaurant);
    } catch (err: any) {
      log.warn('RestaurantRepository.listBookable error:', err.message);
      return [];
    }
  }

  /**
   * Resilient direct table update helper that gracefully strips columns missing from remote schema cache
   */
}
