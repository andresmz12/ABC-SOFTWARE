// Edge Function: manage-employee
// A company creates and manages the logins of its field employees.
//   action: 'create'         { full_name, email, phone?, password, language? }
//   action: 'update'         { employee_id, full_name?, phone? }
//   action: 'reset_password' { employee_id, password }
//   action: 'set_status'     { employee_id, status: 'active' | 'inactive' }
// The caller is identified from the JWT and must be an APPROVED company; every
// employee touched must belong to that company. Employees can never call this
// for themselves (they have no companies row).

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
const MAX_EMPLOYEES = 100;

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return fail('method', 'Method not allowed', 405);

  const token = (req.headers.get('Authorization') ?? '').replace(/^bearer\s+/i, '').trim();
  if (!token) return fail('unauthorized', 'Unauthorized', 401);
  const { data: { user }, error: authErr } = await admin.auth.getUser(token);
  if (authErr || !user) return fail('unauthorized', 'Unauthorized', 401);

  const { data: company } = await admin
    .from('companies')
    .select('user_id, company_name, country, preferred_language, status')
    .eq('user_id', user.id)
    .maybeSingle();
  if (!company) return fail('forbidden', 'Only companies can manage employees', 403);
  if (company.status !== 'approved') return fail('not_approved', 'Your company must be approved first', 403);

  let body: any;
  try { body = await req.json(); } catch { return fail('bad_request', 'Invalid JSON'); }
  const action = body?.action;

  // Load + authorise an employee that must belong to this company.
  const ownEmployee = async (id: unknown) => {
    if (typeof id !== 'string') return null;
    const { data } = await admin.from('employees').select('*').eq('id', id).eq('company_id', user.id).maybeSingle();
    return data;
  };

  const validPassword = (p: unknown): p is string => typeof p === 'string' && p.length >= 8 && p.length <= 72;

  if (action === 'create') {
    const full_name = String(body.full_name ?? '').trim();
    const email = String(body.email ?? '').trim().toLowerCase();
    const phone = String(body.phone ?? '').trim();
    if (full_name.length < 2) return fail('invalid_name', 'Enter the employee name');
    if (!EMAIL_RE.test(email)) return fail('invalid_email', 'Enter a valid email');
    if (!validPassword(body.password)) return fail('weak_password', 'Password must be at least 8 characters');

    const { count } = await admin.from('employees').select('id', { count: 'exact', head: true }).eq('company_id', user.id);
    if ((count ?? 0) >= MAX_EMPLOYEES) return fail('limit', 'Employee limit reached');

    const created = await admin.auth.admin.createUser({
      email,
      password: body.password,
      email_confirm: true,
      user_metadata: { role: 'employee' },
    });
    if (created.error || !created.data.user) {
      const msg = created.error?.message ?? 'Could not create user';
      return /already|registered|exists/i.test(msg)
        ? fail('email_taken', 'That email is already registered')
        : fail('create_failed', msg, 500);
    }

    const lang = body.language === 'es' ? 'es' : 'en';
    const { data: emp, error: insErr } = await admin.from('employees').insert({
      user_id: created.data.user.id,
      company_id: user.id,
      company_name: company.company_name,
      full_name,
      phone,
      email,
      country: company.country ?? 'usa',
      preferred_language: lang,
    }).select('*').single();
    if (insErr) {
      await admin.auth.admin.deleteUser(created.data.user.id); // roll back the orphan login
      return fail('create_failed', insErr.message, 500);
    }
    return json({ ok: true, employee: emp });
  }

  const emp = await ownEmployee(body.employee_id);
  if (!emp) return fail('not_found', 'Employee not found', 404);

  if (action === 'update') {
    const patch: Record<string, string> = {};
    if (typeof body.full_name === 'string' && body.full_name.trim().length >= 2) patch.full_name = body.full_name.trim();
    if (typeof body.phone === 'string') patch.phone = body.phone.trim();
    if (!Object.keys(patch).length) return fail('nothing', 'Nothing to update');
    const { data, error } = await admin.from('employees').update(patch).eq('id', emp.id).select('*').single();
    if (error) return fail('update_failed', error.message, 500);
    return json({ ok: true, employee: data });
  }

  if (action === 'reset_password') {
    if (!validPassword(body.password)) return fail('weak_password', 'Password must be at least 8 characters');
    const { error } = await admin.auth.admin.updateUserById(emp.user_id, { password: body.password });
    if (error) return fail('update_failed', error.message, 500);
    return json({ ok: true });
  }

  if (action === 'set_status') {
    const status = body.status === 'inactive' ? 'inactive' : 'active';
    const { error: banErr } = await admin.auth.admin.updateUserById(emp.user_id, {
      ban_duration: status === 'inactive' ? '876000h' : 'none',
    });
    if (banErr) return fail('update_failed', banErr.message, 500);
    const { data, error } = await admin.from('employees').update({ status }).eq('id', emp.id).select('*').single();
    if (error) return fail('update_failed', error.message, 500);
    return json({ ok: true, employee: data });
  }

  return fail('bad_action', 'Unknown action');
});
