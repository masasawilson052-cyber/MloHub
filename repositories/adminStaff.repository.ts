import { supabase, isSupabaseConfigured } from '../lib/supabase';
import type { AdminPermission, UserRole } from '../db/types';

export interface MyAdminPermissionsState {
  is_staff: boolean;
  roles: UserRole[];
  permissions: AdminPermission[];
  aal: string | null;
}

export interface AdminStaffMember {
  id: string;
  email: string;
  full_name: string;
  phone?: string | null;
  role: UserRole;
  roles: UserRole[];
  status: 'ACTIVE' | 'SUSPENDED' | string;
  last_sign_in_at?: string | null;
  mfa_enabled: boolean;
  created_at: string;
}

export const AdminStaffRepository = {
  async getMyPermissions(): Promise<MyAdminPermissionsState> {
    if (!isSupabaseConfigured) {
      return { is_staff: false, roles: [], permissions: [], aal: null };
    }
    const { data, error } = await supabase.rpc('get_my_admin_permissions');
    if (error || !data) {
      return { is_staff: false, roles: [], permissions: [], aal: null };
    }
    const row = data as Record<string, unknown>;
    return {
      is_staff: Boolean(row.is_staff),
      roles: Array.isArray(row.roles) ? (row.roles as UserRole[]) : [],
      permissions: Array.isArray(row.permissions) ? (row.permissions as AdminPermission[]) : [],
      aal: typeof row.aal === 'string' ? row.aal : null,
    };
  },

  async listStaff(): Promise<AdminStaffMember[]> {
    const { data, error } = await supabase.rpc('get_admin_staff_list');
    if (error) throw new Error(error.message);
    const payload = (data || {}) as { staff?: AdminStaffMember[] };
    return Array.isArray(payload.staff) ? payload.staff : [];
  },

  async inviteStaff(params: {
    email: string;
    fullName: string;
    roles: UserRole[];
    reason?: string;
  }): Promise<void> {
    const { data, error } = await supabase.functions.invoke('admin-staff-invite', {
      body: {
        email: params.email.trim(),
        fullName: params.fullName.trim(),
        roles: params.roles,
        reason: params.reason?.trim() || 'Staff invitation',
      },
    });
    if (error) throw new Error(error.message);
    if (data && typeof data === 'object' && (data as { success?: boolean }).success === false) {
      throw new Error(String((data as { message?: string; error?: string }).message || (data as { error?: string }).error || 'Invite failed'));
    }
  },

  async updateStaffRoles(userId: string, roles: UserRole[], reason?: string): Promise<void> {
    const { error } = await supabase.rpc('update_admin_staff_roles_secure', {
      p_user_id: userId,
      p_roles: roles,
      p_reason: reason?.trim() || 'Staff role update',
    });
    if (error) throw new Error(error.message);
  },

  async setStaffActive(userId: string, active: boolean, reason?: string): Promise<void> {
    const { error } = await supabase.rpc('set_admin_staff_active_secure', {
      p_user_id: userId,
      p_active: active,
      p_reason: reason?.trim() || (active ? 'Reactivate staff' : 'Deactivate staff'),
    });
    if (error) throw new Error(error.message);
  },
};
