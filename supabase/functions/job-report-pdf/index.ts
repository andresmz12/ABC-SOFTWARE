// Edge Function: job-report-pdf
// Generates the field-report PDF (all included photos + notes) for a job, stores it
// in the private `job-reports` bucket and returns a short-lived signed URL.
// Callers: the job's accepted provider (company/independent) or an admin.
// Body: { job_id: uuid, lang?: 'en'|'es' }

import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import * as PDFLib from 'https://esm.sh/pdf-lib@1.17.1';
import { buildReportPdf } from '../_shared/reportPdf.ts';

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

const MAX_PHOTOS = 40;                 // keep the PDF (and memory) bounded
const MAX_TOTAL_BYTES = 60 * 1024 * 1024;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const token = (req.headers.get('Authorization') ?? '').replace(/^bearer\s+/i, '').trim();
  const { data: { user } } = await admin.auth.getUser(token);
  if (!user) return json({ error: 'Unauthorized' }, 401);

  let body: any;
  try { body = await req.json(); } catch { return json({ error: 'Invalid JSON' }, 400); }
  const jobId = String(body?.job_id ?? '');
  if (!UUID_RE.test(jobId)) return json({ error: 'Invalid job_id' }, 400);
  const lang: 'en' | 'es' = body?.lang === 'es' ? 'es' : 'en';

  // ── Authorisation: admin, or the accepted provider of this job ────────────
  const [{ data: adminRow }, { data: app }] = await Promise.all([
    admin.from('admins').select('id').eq('id', user.id).maybeSingle(),
    admin.from('job_applications').select('provider_id')
      .eq('job_request_id', jobId).eq('provider_id', user.id).eq('status', 'accepted').maybeSingle(),
  ]);
  if (!adminRow && !app) return json({ error: 'Forbidden' }, 403);

  const { data: job } = await admin.from('job_requests').select('*').eq('id', jobId).maybeSingle();
  if (!job) return json({ error: 'Job not found' }, 404);

  const { data: acc } = await admin.from('job_applications').select('provider_id')
    .eq('job_request_id', jobId).eq('status', 'accepted').maybeSingle();
  const providerId = acc?.provider_id ?? user.id;

  const [{ data: report }, { data: entries }, { data: assigns }, { data: comp }, { data: indep }] = await Promise.all([
    admin.from('job_reports').select('*').eq('job_request_id', jobId).maybeSingle(),
    admin.from('job_report_entries').select('*').eq('job_request_id', jobId).eq('included', true).order('created_at'),
    admin.from('job_assignments').select('employee_id').eq('job_request_id', jobId),
    admin.from('companies').select('company_name').eq('user_id', providerId).maybeSingle(),
    admin.from('independents').select('full_name').eq('user_id', providerId).maybeSingle(),
  ]);
  if (!entries?.length) return json({ error: 'no_entries', message: 'The report has no entries yet' }, 422);

  const teamIds = [...new Set((assigns ?? []).map((a: any) => a.employee_id))];
  const { data: team } = teamIds.length
    ? await admin.from('employees').select('full_name').in('user_id', teamIds)
    : { data: [] as any[] };

  // ── Download photos (bounded) ─────────────────────────────────────────────
  let total = 0, photos = 0;
  const withImages = [];
  for (const e of entries) {
    let image: { bytes: Uint8Array } | null = null;
    if (e.photo_path && photos < MAX_PHOTOS && total < MAX_TOTAL_BYTES) {
      const { data: blob, error } = await admin.storage.from('job-photos').download(e.photo_path);
      if (!error && blob) {
        const bytes = new Uint8Array(await blob.arrayBuffer());
        total += bytes.length; photos++;
        image = { bytes };
      }
    }
    withImages.push({ kind: e.kind, note: e.note, author_name: e.author_name, created_at: e.created_at, image });
  }

  const fmtDate = (d?: string | null) => (d ? String(d).slice(0, 10) : '');
  const svc = job.service_type === 'commercial'
    ? (lang === 'es' ? 'Limpieza comercial' : 'Commercial cleaning')
    : (lang === 'es' ? 'Limpieza residencial' : 'Residential cleaning');

  const pdfBytes = await buildReportPdf(PDFLib, {
    lang,
    reportNumber: jobId.slice(0, 8).toUpperCase(),
    providerName: comp?.company_name ?? indep?.full_name ?? '',
    jobTitle: job.title ? `${job.title} (${svc})` : svc,
    address: [job.address, job.city, job.state].filter(Boolean).join(', '),
    scheduledDate: `${fmtDate(job.scheduled_date)} ${job.scheduled_time ?? ''}`.trim(),
    completedAt: job.completed_at ? String(job.completed_at).slice(0, 16).replace('T', ' ') : null,
    summary: report?.summary ?? '',
    team: (team ?? []).map((t: any) => t.full_name),
    entries: withImages as any,
    generatedAt: new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC',
  });

  // ── Store + sign ──────────────────────────────────────────────────────────
  const path = `${jobId}/report-${Date.now()}.pdf`;
  const { error: upErr } = await admin.storage.from('job-reports')
    .upload(path, pdfBytes, { contentType: 'application/pdf', upsert: false });
  if (upErr) return json({ error: 'upload_failed', message: upErr.message }, 500);

  if (report) {
    await admin.from('job_reports').update({ pdf_path: path, pdf_generated_at: new Date().toISOString() }).eq('id', report.id);
    if (report.pdf_path) await admin.storage.from('job-reports').remove([report.pdf_path]); // keep one PDF per job
  }

  const { data: signed, error: signErr } = await admin.storage.from('job-reports').createSignedUrl(path, 3600);
  if (signErr || !signed) return json({ error: 'sign_failed', message: signErr?.message }, 500);

  return json({ ok: true, url: signed.signedUrl, photos, skipped: entries.filter((e: any) => e.photo_path).length - photos });
});
