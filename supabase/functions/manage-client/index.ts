// Edge Function: manage-client
// An admin creates / edits "managed" clients: commercial accounts (e.g. a retail
// chain) that are run only by the platform and have no login of their own.
//
//   action: 'create' { full_name, country, email?, phone?, address?, city?, zip?, notes?, language? }
//   action: 'update' { user_id, full_name?, email?, phone?, address?, city?, zip?, notes? }
//
// Behind the scenes a client needs an auth user (jobs, work orders and invoices
// all reference it). We create one with a random password and ban it, so nobody
// can ever sign in as it. Its login email is a private plus-alias of the admin's
// own address; the real contact/billing email lives on clients.email.

import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const admin = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
);

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Content-Type': 'application/json',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: cors });
const fail = (code: string, message: string, status = 400) => json({ error: code, message }, status);

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const str = (v: unknown, max = 300) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

function randomPassword(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** me@gmail.com -> me+managed-ab12cd34@gmail.com (delivers to the admin if anything is ever sent). */
function aliasFor(adminEmail: string): string {
  const [local, domain] = adminEmail.toLowerCase().split('@');
  const tag = crypto.randomUUID().replace(/-/g, '').slice(0, 10);
  return `${local.split('+')[0]}+managed-${tag}@${domain}`;
}

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return fail('method', 'Method not allowed', 405);

  const token = (req.headers.get('Authorization') ?? '').replace(/^bearer\s+/i, '').trim();
  if (!token) return fail('unauthorized', 'Unauthorized', 401);
  const { data: { user }, error: authErr } = await admin.auth.getUser(token);
  if (authErr || !user) return fail('unauthorized', 'Unauthorized', 401);

  const { data: isAdmin } = await admin.from('admins').select('id').eq('id', user.id).maybeSingle();
  if (!isAdmin) return fail('forbidden', 'Admins only', 403);

  let body: any;
  try { body = await req.json(); } catch { return fail('bad_request', 'Invalid JSON'); }

  if (body?.action === 'create') {
    const full_name = str(body.full_name, 120);
    const country = body.country === 'colombia' ? 'colombia' : 'usa';
    const email = str(body.email, 200).toLowerCase();
    if (full_name.length < 2) return fail('invalid_name', 'Enter the client name');
    if (email && !EMAIL_RE.test(email)) return fail('invalid_email', 'Enter a valid email');
    if (!user.email) return fail('no_admin_email', 'Admin account has no email', 500);

    const created = await admin.auth.admin.createUser({
      email: aliasFor(user.email),
      password: randomPassword(),
      email_confirm: true,
      user_metadata: { role: 'client', managed: true },
      ban_duration: '876000h', // nobody can ever sign in as this client
    });
    if (created.error || !created.data.user) {
      return fail('create_failed', created.error?.message ?? 'Could not create client', 500);
    }
    const uid = created.data.user.id;
    const rollback = () => admin.auth.admin.deleteUser(uid);

    const { error: uErr } = await admin.from('users').insert({
      id: uid,
      email: created.data.user.email,
      role: 'client',
      status: 'approved',
      country,
      preferred_language: body.language === 'es' ? 'es' : 'en',
    });
    if (uErr) { await rollback(); return fail('create_failed', uErr.message, 500); }

    const { data: client, error: cErr } = await admin.from('clients').insert({
      user_id: uid,
      full_name,
      email: email || null,
      phone: str(body.phone, 40),
      address: str(body.address, 200),
      city: str(body.city, 100),
      zip: str(body.zip, 20),
      country,
      managed: true,
      status: 'approved',
      notes: str(body.notes, 1000) || null,
    }).select('user_id, full_name, email, phone, address, city, zip, country, managed').single();
    if (cErr) {
      await admin.from('users').delete().eq('id', uid);
      await rollback();
      return fail('create_failed', cErr.message, 500);
    }
    return json({ ok: true, client });
  }

  if (body?.action === 'update') {
    if (typeof body.user_id !== 'string') return fail('bad_request', 'user_id required');
    const { data: existing } = await admin.from('clients').select('user_id, managed').eq('user_id', body.user_id).maybeSingle();
    if (!existing?.managed) return fail('not_found', 'Managed client not found', 404);

    const patch: Record<string, unknown> = {};
    if (typeof body.full_name === 'string' && str(body.full_name).length >= 2) patch.full_name = str(body.full_name, 120);
    if (typeof body.email === 'string') {
      const e = str(body.email, 200).toLowerCase();
      if (e && !EMAIL_RE.test(e)) return fail('invalid_email', 'Enter a valid email');
      patch.email = e || null;
    }
    for (const k of ['phone', 'address', 'city', 'zip', 'notes'] as const) {
      if (typeof body[k] === 'string') patch[k] = str(body[k], k === 'notes' ? 1000 : 200);
    }
    if (!Object.keys(patch).length) return fail('nothing', 'Nothing to update');
    const { data, error } = await admin.from('clients').update(patch).eq('user_id', body.user_id)
      .select('user_id, full_name, email, phone, address, city, zip, country, managed').single();
    if (error) return fail('update_failed', error.message, 500);
    return json({ ok: true, client: data });
  }

  return fail('bad_action', 'Unknown action');
});
