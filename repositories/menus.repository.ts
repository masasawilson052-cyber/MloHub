import { supabase, isSupabaseConfigured } from '../lib/supabase';
import {
  MenuCategory,
  MenuItem,
  BranchMenuItem,
  ItemStockStatus,
  MenuModifierGroup,
  MenuModifierOption,
  TodayItemAvailabilityPublic,
  TodayItemAvailabilityStaff,
} from '../types/domain';

import { BranchMenuRepository } from './menus/branchMenus.repository';
import { MenuModifiersRepository } from './menus/menuModifiers.repository';

export class MenuRepository {
  private static mapRowToCategory(row: any): MenuCategory {
    return {
      id: row.id,
      restaurantId: row.restaurant_id,
      nameEn: row.name_en,
      nameSw: row.name_sw,
      description: row.description,
      displayOrder: row.display_order || 1,
      isActive: row.is_active ?? true,
      createdAt: row.created_at || new Date().toISOString(),
      updatedAt: row.updated_at,
    };
  }

  private static mapRowToItem(row: any): MenuItem {
    return {
      id: row.id,
      restaurantId: row.restaurant_id,
      categoryId: row.category_id,
      name: row.name_en || row.name_sw || '',
      nameEn: row.name_en,
      nameSw: row.name_sw,
      description: row.description_en || row.description_sw,
      descriptionEn: row.description_en,
      descriptionSw: row.description_sw,
      basePrice: row.price_tzs || 0,
      priceTzs: row.price_tzs || 0,
      currency: 'TZS',
      photoUrl: row.photo_url,
      photoCardUrl: row.photo_card_url,
      imageUrl: row.photo_url,
      stockQuantity: row.stock_quantity ?? 50,
      isAvailable: row.is_available ?? true,
      isArchived: row.is_archived ?? false,
      preparationMinutes: row.estimated_prep_time_minutes || 20,
      dietaryTags: row.dietary_tags || [],
      spiceLevel: row.spice_level || 'Mild',
      createdAt: row.created_at || new Date().toISOString(),
      updatedAt: row.updated_at || new Date().toISOString(),
    };
  }

  public static async listCategories(restaurantId: string): Promise<MenuCategory[]> {
    if (!isSupabaseConfigured()) return [];

    const { data, error } = await supabase
      .from('menu_categories')
      .select('*')
      .eq('restaurant_id', restaurantId)
      .eq('is_active', true)
      .order('display_order', { ascending: true });

    if (error) {
      console.error(`MenuRepository.listCategories(${restaurantId}) error:`, error.message);
      throw new Error(`Failed to load menu categories: ${error.message}`);
    }

    return (data || []).map(this.mapRowToCategory);
  }

  public static async createCategory(category: Partial<MenuCategory>): Promise<MenuCategory> {
    if (!isSupabaseConfigured()) {
      throw new Error('Supabase client is not configured.');
    }

    if (!category.restaurantId) {
      throw new Error('restaurantId is required to create a menu category.');
    }
    const nameEn = (category.nameEn || '').trim();
    const nameSw = (category.nameSw || category.nameEn || '').trim();
    if (!nameEn && !nameSw) {
      throw new Error('Category name is required.');
    }

    const row = {
      id: category.id || `cat_${Date.now()}`,
      restaurant_id: category.restaurantId,
      name_en: nameEn || nameSw,
      name_sw: nameSw || nameEn,
      display_order: category.displayOrder || 1,
      is_active: category.isActive ?? true,
    };

    const { data, error } = await supabase
      .from('menu_categories')
      .insert(row)
      .select()
      .single();

    if (error) {
      console.error('MenuRepository.createCategory error:', error.message);
      throw new Error(`Failed to create category: ${error.message}`);
    }

    return this.mapRowToCategory(data);
  }

  public static async archiveCategory(id: string): Promise<void> {
    if (!isSupabaseConfigured()) {
      throw new Error('Supabase client is not configured.');
    }

    const { error } = await supabase
      .from('menu_categories')
      .update({ is_active: false })
      .eq('id', id);

    if (error) {
      console.error(`MenuRepository.archiveCategory(${id}) error:`, error.message);
      throw new Error(`Failed to archive category: ${error.message}`);
    }
  }

  public static async listItems(restaurantId: string, categoryId?: string): Promise<MenuItem[]> {
    if (!isSupabaseConfigured()) return [];

    let query = supabase
      .from('menu_items')
      .select('*')
      .eq('restaurant_id', restaurantId)
      .eq('is_archived', false);

    if (categoryId) {
      query = query.eq('category_id', categoryId);
    }

    const { data, error } = await query.order('created_at', { ascending: true });
    if (error) {
      console.error(`MenuRepository.listItems(${restaurantId}) error:`, error.message);
      throw new Error(`Failed to load menu items: ${error.message}`);
    }

    return (data || []).map(this.mapRowToItem);
  }

  public static async searchItems(
    queryText: string,
    options?: { restaurantId?: string; maxPrice?: number }
  ): Promise<MenuItem[]> {
    if (!isSupabaseConfigured()) return [];

    let query = supabase
      .from('menu_items')
      .select('*')
      .eq('is_archived', false)
      .eq('is_available', true);

    if (options?.restaurantId) {
      query = query.eq('restaurant_id', options.restaurantId);
    }
    if (options?.maxPrice) {
      query = query.lte('price_tzs', options.maxPrice);
    }

    const q = queryText.trim();
    if (q) {
      query = query.or(`name_en.ilike.%${q}%,name_sw.ilike.%${q}%,description_en.ilike.%${q}%,description_sw.ilike.%${q}%`);
    }

    const { data, error } = await query.order('price_tzs', { ascending: true });
    if (error) {
      console.error('MenuRepository.searchItems error:', error.message);
      throw new Error(`Failed to search menu items: ${error.message}`);
    }

    return (data || []).map(this.mapRowToItem);
  }

  public static async getItemById(id: string): Promise<MenuItem | null> {
    if (!isSupabaseConfigured()) return null;

    const { data, error } = await supabase
      .from('menu_items')
      .select('*')
      .eq('id', id)
      .maybeSingle();

    if (error) {
      console.error(`MenuRepository.getItemById(${id}) error:`, error.message);
      throw new Error(`Failed to load menu item: ${error.message}`);
    }

    return data ? this.mapRowToItem(data) : null;
  }

  public static async createItem(item: Partial<MenuItem>): Promise<MenuItem> {
    if (!isSupabaseConfigured()) {
      throw new Error('Supabase client is not configured.');
    }

    const nameEn = (item.nameEn || item.name || '').trim();
    const nameSw = (item.nameSw || item.name || '').trim();
    if (!nameEn && !nameSw) {
      throw new Error('Menu item name is required.');
    }

    const priceTzs = item.priceTzs ?? item.basePrice;
    if (!Number.isSafeInteger(priceTzs) || Number(priceTzs) <= 0) {
      throw new Error('Menu item price is required.');
    }

    const row = {
      id: item.id || `item_${Date.now()}`,
      restaurant_id: item.restaurantId,
      category_id: item.categoryId,
      name_en: nameEn || nameSw,
      name_sw: nameSw || nameEn,
      description_en: item.descriptionEn || item.description,
      description_sw: item.descriptionSw || item.description,
      price_tzs: priceTzs,
      photo_url: item.photoUrl || item.imageUrl,
      photo_card_url: item.photoCardUrl || null,
      stock_quantity: item.stockQuantity ?? 50,
      is_available: item.isAvailable ?? true,
      is_archived: false,
      estimated_prep_time_minutes: item.preparationMinutes || 20,
      dietary_tags: item.dietaryTags || [],
      spice_level: item.spiceLevel || 'Mild',
      updated_at: new Date().toISOString(),
    };

    const { data, error } = await supabase
      .from('menu_items')
      .insert(row)
      .select()
      .single();

    if (error) {
      console.error('MenuRepository.createItem error:', error.message);
      throw new Error(`Failed to create menu item: ${error.message}`);
    }

    return this.mapRowToItem(data);
  }

  public static async updateItem(id: string, updates: Partial<MenuItem>): Promise<MenuItem> {
    if (!isSupabaseConfigured()) {
      throw new Error('Supabase client is not configured.');
    }

    const payload: any = {
      updated_at: new Date().toISOString(),
    };

    if (updates.nameEn !== undefined || updates.name !== undefined) {
      payload.name_en = updates.nameEn || updates.name;
    }
    if (updates.nameSw !== undefined || updates.name !== undefined) {
      payload.name_sw = updates.nameSw || updates.name;
    }
    if (updates.descriptionEn !== undefined || updates.description !== undefined) {
      payload.description_en = updates.descriptionEn || updates.description;
    }
    if (updates.descriptionSw !== undefined || updates.description !== undefined) {
      payload.description_sw = updates.descriptionSw || updates.description;
    }
    // Prices are audited-only: never sent through direct table UPDATE.
    // Call MenuRepository.updateItemBasePriceSecure() instead.
    if (updates.categoryId !== undefined) {
      payload.category_id = updates.categoryId;
    }
    if (updates.photoUrl !== undefined || updates.imageUrl !== undefined) {
      payload.photo_url = (updates.photoUrl ?? updates.imageUrl) || null;
    }
    if (updates.photoCardUrl !== undefined) {
      payload.photo_card_url = updates.photoCardUrl || null;
    }
    if (updates.stockQuantity !== undefined) {
      payload.stock_quantity = updates.stockQuantity;
    }
    if (updates.isAvailable !== undefined) {
      payload.is_available = updates.isAvailable;
    }
    if (updates.isArchived !== undefined) {
      payload.is_archived = updates.isArchived;
    }
    if (updates.preparationMinutes !== undefined) {
      payload.estimated_prep_time_minutes = updates.preparationMinutes;
    }
    if (updates.dietaryTags !== undefined) {
      payload.dietary_tags = updates.dietaryTags;
    }
    if (updates.spiceLevel !== undefined) {
      payload.spice_level = updates.spiceLevel;
    }

    const { data, error } = await supabase
      .from('menu_items')
      .update(payload)
      .eq('id', id)
      .select()
      .single();

    if (error) {
      console.error(`MenuRepository.updateItem(${id}) error:`, error.message);
      throw new Error(`Failed to update menu item: ${error.message}`);
    }

    return this.mapRowToItem(data);
  }

  public static async archiveItem(id: string): Promise<void> {
    if (!isSupabaseConfigured()) {
      throw new Error('Supabase client is not configured.');
    }

    const { error } = await supabase
      .from('menu_items')
      .update({
        is_archived: true,
        is_available: false,
        updated_at: new Date().toISOString(),
      })
      .eq('id', id);

    if (error) {
      console.error(`MenuRepository.archiveItem(${id}) error:`, error.message);
      throw new Error(`Failed to archive menu item: ${error.message}`);
    }
  }

  public static async setAvailability(id: string, isAvailable: boolean): Promise<MenuItem> {
    if (!isSupabaseConfigured()) {
      throw new Error('Supabase client is not configured.');
    }

    const { data, error } = await supabase
      .from('menu_items')
      .update({
        is_available: isAvailable,
        last_availability_verified_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq('id', id)
      .select()
      .single();
    if (error) {
      console.error(`MenuRepository.setAvailability(${id}) error:`, error.message);
      throw new Error(`Failed to update availability: ${error.message}`);
    }
    return this.mapRowToItem(data);
  }
  public static async bulkSetAvailability(ids: string[], isAvailable: boolean): Promise<void> {
    if (!isSupabaseConfigured()) {
      throw new Error('Supabase client is not configured.');
    }
    if (!ids || ids.length === 0) return;
    const { error } = await supabase
      .from('menu_items')
      .update({
        is_available: isAvailable,
        last_availability_verified_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .in('id', ids);
    if (error) {
      console.error(`MenuRepository.bulkSetAvailability error:`, error.message);
      throw new Error(`Failed to update items availability: ${error.message}`);
    }
  }
  public static setBranchPrice = BranchMenuRepository.setBranchPrice;
  public static listBranchPrices = BranchMenuRepository.listBranchPrices;
  public static updateItemBasePriceSecure = BranchMenuRepository.updateItemBasePriceSecure;
  public static verifyPrice = BranchMenuRepository.verifyPrice;
  public static setItemOperationalAvailability = BranchMenuRepository.setItemOperationalAvailability;
  public static bulkSetItemsOperationalAvailability = BranchMenuRepository.bulkSetItemsOperationalAvailability;
  public static getBranchMenuItems = BranchMenuRepository.getBranchMenuItems;
  public static updateBranchItemPriceSecure = BranchMenuRepository.updateBranchItemPriceSecure;
  public static setBranchItemsDailyLimits = BranchMenuRepository.setBranchItemsDailyLimits;
  public static getTodayItemAvailabilityPublic = BranchMenuRepository.getTodayItemAvailabilityPublic;
  public static getTodayItemAvailability = BranchMenuRepository.getTodayItemAvailability;
  public static getModifiersForItem = MenuModifiersRepository.getModifiersForItem;
  public static validateModifierGroups = MenuModifiersRepository.validateModifierGroups;
  public static replaceModifiersForItem = MenuModifiersRepository.replaceModifiersForItem;
}