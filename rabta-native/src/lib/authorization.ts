import { supabase } from './supabase';

export type AppRole = 'rider' | 'vendor' | 'admin';

export type AuthorizationResult = {
  allowed: boolean;
  message: string;
  status?: string;
  permissions?: string[];
  canAcceptTasks?: boolean;
};

export async function authorizeAccount(
  role: AppRole,
): Promise<AuthorizationResult> {
  const { data: auth, error: authError } =
    await supabase.auth.getUser();

  if (authError || !auth.user) {
    return {
      allowed: false,
      message: 'Please sign in again.',
    };
  }

  const userId = auth.user.id;
  if (role === 'rider') {
    const { data, error } = await supabase
      .from('rider_profiles')
      .select('verification_status')
      .eq('user_id', userId)
      .maybeSingle();

    if (error) {
      return { allowed: false, message: error.message };
    }

    // A real rider profile is authoritative for legacy website-created
    // accounts whose auth metadata may be missing or outdated.
    if (!data) {
      // Match the existing Rider web portal: restore a missing profile for
      // an authenticated account after an operational data reset. RLS limits
      // insertion to this user's own profile, and the new profile remains
      // unsubmitted, so this never grants task-acceptance privileges.
      const metadata = auth.user.user_metadata ?? {};

      const { data: created, error: createError } = await supabase
        .from('rider_profiles')
        .insert({
          user_id: userId,
          full_name: String(metadata.full_name ?? ''),
          whatsapp_mobile: String(metadata.whatsapp_mobile ?? auth.user.phone ?? ''),
          verification_status: 'unsubmitted',
        })
        .select('verification_status')
        .single();

      if (createError) {
        return {
          allowed: false,
          message: createError.message,
        };
      }

      return {
        allowed: true,
        message: 'Complete your rider profile and submit your documents for approval.',
        status: created.verification_status,
        canAcceptTasks: false,
      };
    }

    return {
      allowed: true,
      message:
        data.verification_status === 'approved'
          ? 'Rider account approved.'
          : 'Your account is awaiting rider approval.',
      status: data.verification_status,
      canAcceptTasks: data.verification_status === 'approved',
    };
  }

  if (role === 'vendor') {
    const { data, error } = await supabase
      .from('vendor_profiles')
      .select('account_status')
      .eq('user_id', userId)
      .maybeSingle();

    if (error) {
      return { allowed: false, message: error.message };
    }

    // A real vendor profile is authoritative for website-created accounts.
    if (!data) {
      // A missing profile is an onboarding state, not an authorization claim.
      // Vendor data access remains protected by profile ownership, RLS and RPC checks.
      return {
        allowed: true,
        message: 'Complete your business profile to get started.',
        status: 'profile_incomplete',
      };
    }

    if (data.account_status === 'suspended') {
      return {
        allowed: false,
        message: 'Your vendor account is suspended. Contact RABTA support.',
        status: data.account_status,
      };
    }

    return {
      allowed: true,
      message: `Vendor account: ${data.account_status}.`,
      status: data.account_status,
    };
  }

  const { data: staff, error: staffError } = await supabase
    .from('admin_staff')
    .select('role_key,is_active')
    .eq('user_id', userId)
    .maybeSingle();

  if (staffError) {
    return { allowed: false, message: staffError.message };
  }

  if (!staff || !staff.is_active) {
    return {
      allowed: false,
      message: 'Administrator access denied.',
    };
  }

  const { data: roleData, error: roleError } = await supabase
    .from('admin_roles')
    .select('permissions')
    .eq('role_key', staff.role_key)
    .single();

  if (roleError) {
    return { allowed: false, message: roleError.message };
  }

  const permissions = Array.isArray(roleData.permissions)
    ? roleData.permissions
    : [];

  // The native Admin build is the owner-only Super Admin companion.
  // Departmental staff must continue using their permission-scoped web portal.
  if (!permissions.includes('*')) {
    return {
      allowed: false,
      message: 'The RABTA Super Admin app is restricted to the platform owner.',
    };
  }

  return {
    allowed: true,
    message: 'Super Admin access verified.',
    permissions,
  };
}