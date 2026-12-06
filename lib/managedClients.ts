import { supabase } from '@/lib/supabase';

export interface ManagedClientInput {
  full_name: string;
  country: 'usa' | 'colombia';
  email?: string;
  phone?: string;
  address?: string;
  city?: string;
  zip?: string;
  notes?: string;
  language?: 'en' | 'es';
}

export interface ManagedClient {
  user_id: string;
  full_name: string;
  email: string | null;
  phone: string;
  address: string;
  city: string;
  zip: string;
  country: string;
  managed: boolean;
}

async function fnError(error: any): Promise<Error> {
  let body: any = null;
  try { body = await error?.context?.json?.(); } catch { /* ignore */ }
  return new Error(body?.message ?? body?.error ?? error?.message ?? 'Request failed');
}

/** Admin only: creates a client that has no login and is run by the platform. */
export async function createManagedClient(input: ManagedClientInput): Promise<ManagedClient> {
  const { data, error } = await supabase.functions.invoke('manage-client', { body: { action: 'create', ...input } });
  if (error) throw await fnError(error);
  return data.client as ManagedClient;
}
