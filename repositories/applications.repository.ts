import { log } from '../lib/log';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import {
  RestaurantApplication,
  ApplicationStatus,
  RestaurantServiceOffering,
} from '../types/domain';

export interface ApplicationDraftFields {
  owner_name?: string;
  owner_phone?: string;
  owner_email?: string;
  business_name?: string;
  business_type?: string;
  cuisine_type?: string;
  service_offerings?: RestaurantServiceOffering[];
  neighborhood?: string;
  address?: string;
  landmark?: string;
  region?: string;
  district?: string;
  ward?: string;
  latitude?: number | null;
  longitude?: number | null;
  has_tin_or_license?: boolean;
  tin_number?: string;
  notes?: string;
  current_step?: number;
  upload_docs_later?: boolean;
}

export class ApplicationRepository {
  private static mapRowToApplication(row: any): RestaurantApplication {
    let status = (row.status || 'PENDING') as ApplicationStatus;
    let rejectionReason = row.rejection_reason || undefined;
    if (row.notes && typeof row.notes === 'string' && row.notes.startsWith('[CHANGES_REQUESTED]')) {
      status = 'CHANGES_REQUESTED';
      if (!rejectionReason) {
        rejectionReason = row.notes.replace('[CHANGES_REQUESTED]', '').trim();
      }
    }
    return {
      id: row.id,
      applicantUserId: row.applicant_user_id,
      businessName: row.business_name || '',
      ownerName: row.owner_name || '',
      ownerPhone: row.owner_phone || '',
      ownerEmail: row.owner_email || undefined,
      cuisineType: row.cuisine_type || '',
      neighborhood: row.neighborhood || '',
      address: row.address || '',
      landmark: row.landmark || undefined,
      region: row.region || undefined,
      district: row.district || undefined,
      ward: row.ward || undefined,
      latitude: row.latitude !== null && row.latitude !== undefined ? Number(row.latitude) : undefined,
      longitude: row.longitude !== null && row.longitude !== undefined ? Number(row.longitude) : undefined,
      businessType: row.business_type || 'RESTAURANT',
      serviceOfferings: Array.isArray(row.service_offerings) ? row.service_offerings : ['DELIVERY', 'PICKUP'],
      hasTinOrLicense: row.has_tin_or_license ?? false,
      tinNumber: row.tin_number || undefined,
      licenseNumber: row.business_license_number || undefined,
      status,
      rejectionReason,
      notes: row.notes || undefined,
      reviewedBy: row.reviewed_by || undefined,
      reviewedAt: row.reviewed_at || undefined,
      phoneVerifiedAt: row.phone_verified_at || undefined,
      verifiedPhone: row.verified_phone || undefined,
      submittedAt: row.submitted_at || undefined,
      currentStep: typeof row.current_step === 'number' ? row.current_step : 1,
      uploadDocsLater: Boolean(row.upload_docs_later),
      duplicateFlags: Array.isArray(row.duplicate_flags) ? row.duplicate_flags : [],
      duplicateCheckedAt: row.duplicate_checked_at || null,
      requestedChangeItems: Array.isArray(row.requested_change_items) ? row.requested_change_items : [],
      restaurantId: row.restaurant_id || row.restaurantId || undefined,
      createdAt: row.created_at || new Date().toISOString(),
      updatedAt: row.updated_at || new Date().toISOString(),
    };
  }

  public static async listAll(status?: string): Promise<RestaurantApplication[]> {
    if (!isSupabaseConfigured()) return [];

    let query = supabase.from('restaurant_applications').select('*');

    if (status && status !== 'ALL') {
      query = query.eq('status', status);
    }

    const { data, error } = await query.order('created_at', { ascending: false });
    if (error) {
      log.error('ApplicationRepository.listAll error:', error.message);
      throw new Error(`Failed to list applications: ${error.message}`);
    }

    return (data || []).map((r) => this.mapRowToApplication(r));
  }

  public static async listMine(ownerEmailOverride?: string): Promise<RestaurantApplication[]> {
    if (!isSupabaseConfigured()) return [];

    const { data: { user } } = await supabase.auth.getUser();
    const cleanEmail = (ownerEmailOverride || user?.email)?.trim().toLowerCase();

    if (!user && !cleanEmail) return [];

    let query = supabase.from('restaurant_applications').select('*');

    if (user?.id) {
      if (cleanEmail) {
        query = query.or(`applicant_user_id.eq.${user.id},owner_email.ilike.${cleanEmail}`);
      } else {
        query = query.eq('applicant_user_id', user.id);
      }
    } else if (cleanEmail) {
      query = query.ilike('owner_email', cleanEmail);
    }

    const { data, error } = await query.order('updated_at', { ascending: false });
    if (error) {
      log.error('ApplicationRepository.listMine error:', error.message);
      return [];
    }

    const apps = (data || []).map((r) => this.mapRowToApplication(r));

    const approvedWithoutRest = apps.find((a) => a.status === 'APPROVED' && !a.restaurantId);
    if (approvedWithoutRest) {
      try {
        const restQuery = supabase
          .from('restaurants')
          .select('id, name, owner_id')
          .ilike('name', approvedWithoutRest.businessName)
          .order('created_at', { ascending: false })
          .limit(1);

        const { data: matchedByName } = await restQuery.maybeSingle();
        if (matchedByName?.id) {
          approvedWithoutRest.restaurantId = matchedByName.id;
        } else if (approvedWithoutRest.applicantUserId || user?.id) {
          const { data: restRow } = await supabase
            .from('restaurants')
            .select('id')
            .eq('owner_id', approvedWithoutRest.applicantUserId || user!.id)
            .order('created_at', { ascending: false })
            .limit(1)
            .maybeSingle();
          if (restRow?.id) {
            approvedWithoutRest.restaurantId = restRow.id;
          }
        }
      } catch (e) {
        log.warn('[ApplicationRepository] listMine restaurant lookup warning:', e);
      }
    }

    return apps;
  }

  public static async getById(id: string): Promise<RestaurantApplication | null> {
    if (!isSupabaseConfigured()) return null;

    const { data, error } = await supabase
      .from('restaurant_applications')
      .select('*')
      .eq('id', id)
      .maybeSingle();

    if (error) {
      log.error(`ApplicationRepository.getById(${id}) error:`, error.message);
      throw new Error(`Failed to find application: ${error.message}`);
    }

    return data ? this.mapRowToApplication(data) : null;
  }

  /**
   * Saves a server-side application draft via save_restaurant_application_draft RPC.
   * Only callable by the applicant while status is DRAFT or CHANGES_REQUESTED.
   */
  public static async saveDraft(
    applicationId: string | null,
    fields: ApplicationDraftFields
  ): Promise<RestaurantApplication> {
    if (!isSupabaseConfigured()) {
      throw new Error('Supabase client is not configured.');
    }

    const { data, error } = await supabase.rpc('save_restaurant_application_draft', {
      p_application_id: applicationId,
      p_fields: fields,
    });

    if (error || !data) {
      throw new Error(error?.message || 'Failed to save application draft.');
    }

    return this.mapRowToApplication(data);
  }

  /**
   * Submits a server-side draft via submit_restaurant_application RPC.
   * Server validates verified phone, map pin inside service area, and required fields.
   */
  public static async submitDraft(applicationId: string): Promise<{
    success: boolean;
    alreadySubmitted: boolean;
    applicationId: string;
    status: ApplicationStatus;
    submittedAt?: string;
    dedupeKey?: string;
  }> {
    if (!isSupabaseConfigured()) {
      throw new Error('Supabase client is not configured.');
    }

    const { data, error } = await supabase.rpc('submit_restaurant_application', {
      p_application_id: applicationId,
    });

    if (error || !data?.success) {
      throw new Error(error?.message || 'Failed to submit application.');
    }

    return {
      success: true,
      alreadySubmitted: Boolean(data.already_submitted),
      applicationId: data.application_id,
      status: (data.status || 'SUBMITTED') as ApplicationStatus,
      submittedAt: data.submitted_at,
      dedupeKey: data.dedupe_key,
    };
  }

  public static async submit(
    app: Partial<RestaurantApplication>
  ): Promise<RestaurantApplication> {
    if (!app.businessName?.trim()) throw new Error('Business name is required.');
    if (!app.ownerName?.trim()) throw new Error('Owner name is required.');
    if (!app.ownerPhone?.trim()) throw new Error('Owner phone number is required.');
    if (!isSupabaseConfigured()) throw new Error('Supabase client is not configured.');

    const { data: { user }, error: authErr } = await supabase.auth.getUser();
    if (authErr || !user) {
      throw new Error('Confirm your email and sign in before submitting the application.');
    }
    if (app.applicantUserId && app.applicantUserId !== user.id) {
      throw new Error('Application identity does not match your signed-in account.');
    }

    const appId = app.id || `app_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const row = {
      id: appId,
      applicant_user_id: user.id,
      business_name: app.businessName.trim(),
      owner_name: app.ownerName.trim(),
      owner_phone: app.ownerPhone.trim(),
      owner_email: app.ownerEmail?.trim().toLowerCase() || null,
      cuisine_type: app.cuisineType?.trim() || null,
      neighborhood: app.neighborhood?.trim() || null,
      address: app.address?.trim() || null,
      has_tin_or_license: app.hasTinOrLicense ?? false,
      tin_number: app.tinNumber?.trim() || null,
      status: 'PENDING',
      notes: app.notes?.trim() || null,
      updated_at: new Date().toISOString(),
    };

    const { data, error } = await supabase
      .from('restaurant_applications')
      .insert(row)
      .select()
      .single();

    if (error) {
      log.error('ApplicationRepository.submit error:', error.message);
      throw new Error(`Failed to submit application: ${error.message}`);
    }

    return this.mapRowToApplication(data);
  }

  public static async updateStatus(
    id: string,
    status: ApplicationStatus,
    _reviewedBy: string,
    rejectionReason?: string,
    items?: any[]
  ): Promise<RestaurantApplication> {
    if (!isSupabaseConfigured()) {
      throw new Error('Supabase client is not configured.');
    }

    if (status === 'APPROVED') {
      const { data: rpcData, error: rpcError } = await supabase.rpc('approve_restaurant_application', {
        p_application_id: id,
      });

      if (rpcError) {
        log.error('approve_restaurant_application RPC error:', rpcError.message);
        throw new Error(rpcError.message);
      }

      const restaurantId: string | undefined = rpcData?.restaurant_id ?? undefined;
      const app = await this.getById(id);
      if (!app) throw new Error('Application approved but could not be re-fetched.');

      return { ...app, restaurantId };
    }

    if (status === 'REJECTED') {
      const reasonToUse = rejectionReason || 'Application does not meet platform requirements';
      const { error: rpcError } = await supabase.rpc('reject_restaurant_application', {
        p_application_id: id,
        p_reason: reasonToUse,
      });

      if (rpcError) {
        log.error('reject_restaurant_application RPC error:', rpcError.message);
        throw new Error(rpcError.message);
      }

      const app = await this.getById(id);
      if (!app) throw new Error('Application rejected but could not be re-fetched.');
      return app;
    }

    if (status === 'CHANGES_REQUESTED') {
      const reasonToUse = rejectionReason || 'Corrections required for application approval';
      const { error: rpcError } = await supabase.rpc('request_restaurant_application_changes', {
        p_application_id: id,
        p_reason: reasonToUse,
        p_items: items && items.length > 0 ? items : null,
      });

      if (rpcError) {
        log.error('request_restaurant_application_changes RPC error:', rpcError.message);
        throw new Error(rpcError.message);
      }

      const app = await this.getById(id);
      if (!app) throw new Error('Application updated but could not be re-fetched.');
      return app;
    }

    throw new Error(`Unsupported direct application status transition: ${status}`);
  }
}
