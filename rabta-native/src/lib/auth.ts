import { supabase } from './supabase';

export async function signIn(email: string, password: string) {
  return supabase.auth.signInWithPassword({
    email: email.trim(),
    password,
  });
}

export async function signUpRider(
  fullName: string,
  email: string,
  password: string,
  whatsappMobile: string,
) {
  return supabase.auth.signUp({
    email: email.trim(),
    password,
    options: {
      data: {
        full_name: fullName.trim(),
        whatsapp_mobile: whatsappMobile.trim(),
        account_type: 'rider',
      },
    },
  });
}

export async function signUpVendor(
  businessName: string,
  email: string,
  password: string,
  mobileNumber: string,
  businessCategory: string,
) {
  const result = await supabase.auth.signUp({
    email: email.trim(),
    password,
    options: {
      data: {
        full_name: businessName.trim(),
        account_type: 'vendor',
        business_name: businessName.trim(),
        mobile_number: mobileNumber.trim(),
        business_category: businessCategory,
      },
    },
  });

  if (result.error) {
    throw result.error;
  }

  if (result.data.session && result.data.user) {
    const { error } = await supabase
      .from('vendor_profiles')
      .insert({
        user_id: result.data.user.id,
        business_name: businessName.trim(),
        mobile_number: mobileNumber.trim(),
        business_category: businessCategory,
      });

    if (error) {
      throw error;
    }
  }

  return result;
}

export async function signOut() {
  return supabase.auth.signOut();
}

export async function getCurrentSession() {
  return supabase.auth.getSession();
}

export function subscribeToAuthChanges(
  callback: (session: Awaited<ReturnType<typeof getCurrentSession>>['data']['session']) => void
) {
  const { data } = supabase.auth.onAuthStateChange((_event, session) => {
    callback(session);
  });

  return data.subscription;
}