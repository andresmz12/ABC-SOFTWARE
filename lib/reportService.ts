// Employees, job assignments and field reports (photos + notes + PDF).
// Authorisation is enforced by RLS (migration 038); this file is just data access.

import * as ImagePicker from 'expo-image-picker';
import { supabase } from '@/lib/supabase';
import type {
  Employee, EntryKind, JobReport, ReportEntry,
} from '@/types';

export const ENTRY_KINDS: { key: EntryKind; en: string; es: string; icon: string; color: string }[] = [
  { key: 'before',   en: 'Before',   es: 'Antes',    icon: 'sunrise',       color: '#3B82F6' },
  { key: 'progress', en: 'Progress', es: 'Durante',  icon: 'activity',      color: '#0077B6' },
  { key: 'after',    en: 'After',    es: 'Después',  icon: 'check-circle',  color: '#06D6A0' },
  { key: 'note',     en: 'Note',     es: 'Nota',     icon: 'file-text',     color: '#9AAAB8' },
  { key: 'issue',    en: 'Issue',    es: 'Problema', icon: 'alert-triangle', color: '#EF476F' },
];

export const REPORT_STATUS_META: Record<string, { en: string; es: string; color: string }> = {
  draft:             { en: 'Draft',             es: 'Borrador',            color: '#9AAAB8' },
  submitted:         { en: 'Sent for review',   es: 'Enviado a revisión',  color: '#F59E0B' },
  approved:          { en: 'Approved',          es: 'Aprobado',            color: '#06D6A0' },
  changes_requested: { en: 'Changes requested', es: 'Cambios solicitados', color: '#EF476F' },
};

// ── Edge-function errors carry a readable message in the response body ───────
async function fnError(error: any): Promise<Error> {
  let body: any = null;
  try { body = await error?.context?.json?.(); } catch { /* ignore */ }
  const e: any = new Error(body?.message ?? body?.error ?? error?.message ?? 'Request failed');
  e.code = body?.error;
  return e;
}

// ── Employees (company) ──────────────────────────────────────────────────────

export async function listEmployees(companyId: string): Promise<Employee[]> {
  const { data, error } = await supabase
    .from('employees').select('*').eq('company_id', companyId).order('full_name');
  if (error) throw new Error(error.message);
  return (data ?? []) as Employee[];
}

async function manage(payload: Record<string, unknown>): Promise<any> {
  const { data, error } = await supabase.functions.invoke('manage-employee', { body: payload });
  if (error) throw await fnError(error);
  return data;
}

export const createEmployee = (p: { full_name: string; email: string; phone?: string; password: string; language: 'en' | 'es' }) =>
  manage({ action: 'create', ...p });
export const updateEmployee = (employee_id: string, p: { full_name?: string; phone?: string }) =>
  manage({ action: 'update', employee_id, ...p });
export const resetEmployeePassword = (employee_id: string, password: string) =>
  manage({ action: 'reset_password', employee_id, password });
export const setEmployeeStatus = (employee_id: string, status: 'active' | 'inactive') =>
  manage({ action: 'set_status', employee_id, status });

/** Readable random password (no ambiguous characters) for the "generate" button. */
export function generatePassword(len = 10): string {
  const chars = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const arr = new Uint32Array(len);
  (globalThis.crypto as any)?.getRandomValues?.(arr);
  return Array.from(arr, (n) => chars[(n || Math.floor(Math.random() * 1e9)) % chars.length]).join('');
}

// ── Assignments ──────────────────────────────────────────────────────────────

export async function getAssignedEmployeeIds(jobId: string): Promise<string[]> {
  const { data, error } = await supabase.from('job_assignments').select('employee_id').eq('job_request_id', jobId);
  if (error) throw new Error(error.message);
  return (data ?? []).map((r: any) => r.employee_id);
}

export async function setAssignments(jobId: string, companyId: string, wanted: string[]): Promise<void> {
  const current = await getAssignedEmployeeIds(jobId);
  const toAdd = wanted.filter((id) => !current.includes(id));
  const toRemove = current.filter((id) => !wanted.includes(id));
  if (toAdd.length) {
    const { error } = await supabase.from('job_assignments').insert(
      toAdd.map((employee_id) => ({ job_request_id: jobId, company_id: companyId, employee_id })),
    );
    if (error) throw new Error(error.message);
  }
  if (toRemove.length) {
    const { error } = await supabase.from('job_assignments').delete()
      .eq('job_request_id', jobId).in('employee_id', toRemove);
    if (error) throw new Error(error.message);
  }
}

/** Jobs assigned to the signed-in employee. */
export async function listAssignedJobs(employeeId: string) {
  const { data, error } = await supabase
    .from('job_assignments')
    .select('job:job_request_id(id, title, service_type, address, city, state, scheduled_date, scheduled_time, status, description, estimated_hours)')
    .eq('employee_id', employeeId);
  if (error) throw new Error(error.message);
  return (data ?? []).map((r: any) => r.job).filter(Boolean);
}

// ── Report + entries ─────────────────────────────────────────────────────────

export async function getOrCreateReport(jobId: string, providerId: string): Promise<JobReport> {
  const { data: existing, error } = await supabase
    .from('job_reports').select('*').eq('job_request_id', jobId).maybeSingle();
  if (error) throw new Error(error.message);
  if (existing) return existing as JobReport;
  const { data, error: insErr } = await supabase
    .from('job_reports').insert({ job_request_id: jobId, provider_id: providerId }).select('*').single();
  if (insErr) throw new Error(insErr.message);
  return data as JobReport;
}

export async function getReport(jobId: string): Promise<JobReport | null> {
  const { data } = await supabase.from('job_reports').select('*').eq('job_request_id', jobId).maybeSingle();
  return (data as JobReport) ?? null;
}

export async function saveSummary(reportId: string, summary: string): Promise<void> {
  const { error } = await supabase.from('job_reports').update({ summary: summary.trim() || null }).eq('id', reportId);
  if (error) throw new Error(error.message);
}

export async function submitReport(reportId: string): Promise<void> {
  const { data, error } = await supabase.from('job_reports')
    .update({ status: 'submitted' }).eq('id', reportId).in('status', ['draft', 'changes_requested']).select('id');
  if (error) throw new Error(error.message);
  if (!data?.length) throw new Error('Report can no longer be submitted');
}

/** Entries for a job, newest last, with short-lived signed URLs for the photos. */
export async function listEntries(jobId: string): Promise<ReportEntry[]> {
  const { data, error } = await supabase
    .from('job_report_entries').select('*').eq('job_request_id', jobId).order('created_at');
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as ReportEntry[];
  const paths = rows.map((r) => r.photo_path).filter(Boolean) as string[];
  if (paths.length) {
    const { data: signed } = await supabase.storage.from('job-photos').createSignedUrls(paths, 3600);
    const map = new Map((signed ?? []).map((s: any) => [s.path, s.signedUrl]));
    rows.forEach((r) => { if (r.photo_path) r.photo_url = (map.get(r.photo_path) as string) ?? null; });
  }
  return rows;
}

export type PickedPhoto = { uri: string; ext: string };

/** Camera or gallery. Quality 0.5 keeps field photos ~300-600 KB (the PDF embeds them). */
export async function pickPhoto(source: 'camera' | 'library'): Promise<PickedPhoto | null> {
  if (source === 'camera') {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) throw new Error('camera_denied');
  }
  const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.5, allowsMultipleSelection: false };
  const res = source === 'camera'
    ? await ImagePicker.launchCameraAsync(opts)
    : await ImagePicker.launchImageLibraryAsync(opts);
  if (res.canceled || !res.assets[0]) return null;
  const a = res.assets[0];
  const m = (a.fileName ?? a.uri).match(/\.([a-zA-Z0-9]+)(?:\?|$)/);
  const ext = m && ['jpg', 'jpeg', 'png'].includes(m[1].toLowerCase()) ? m[1].toLowerCase() : 'jpg';
  return { uri: a.uri, ext };
}

/** Several photos at once from the gallery; the camera adds one per call (call it again for more). */
export async function pickPhotos(source: 'camera' | 'library'): Promise<PickedPhoto[]> {
  if (source === 'camera') {
    const p = await pickPhoto('camera');
    return p ? [p] : [];
  }
  const res = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'], quality: 0.5, allowsMultipleSelection: true, selectionLimit: 20,
  });
  if (res.canceled) return [];
  return res.assets.map((a) => {
    const m = (a.fileName ?? a.uri).match(/\.([a-zA-Z0-9]+)(?:\?|$)/);
    const ext = m && ['jpg', 'jpeg', 'png'].includes(m[1].toLowerCase()) ? m[1].toLowerCase() : 'jpg';
    return { uri: a.uri, ext };
  });
}

export async function addEntry(p: {
  jobId: string;
  kind: EntryKind;
  note: string;
  photo?: PickedPhoto | null;
  authorId: string;
  authorName: string;
  authorRole: 'employee' | 'provider';
}): Promise<void> {
  const note = p.note.trim();
  if (!note && !p.photo) throw new Error('empty_entry');

  let photo_path: string | null = null;
  if (p.photo) {
    const id = (globalThis.crypto as any)?.randomUUID?.() ?? `${Date.now()}_${Math.random().toString(36).slice(2)}`;
    const path = `${p.jobId}/reports/${id}.${p.photo.ext}`;
    const blob = await (await fetch(p.photo.uri)).blob();
    const { error: upErr } = await supabase.storage.from('job-photos').upload(path, blob, {
      contentType: p.photo.ext === 'png' ? 'image/png' : 'image/jpeg', upsert: false,
    });
    if (upErr) throw new Error(upErr.message);
    photo_path = path;
  }

  const { error } = await supabase.from('job_report_entries').insert({
    job_request_id: p.jobId, author_id: p.authorId, author_name: p.authorName, author_role: p.authorRole,
    kind: p.kind, note: note || null, photo_path,
  });
  if (error) {
    if (photo_path) await supabase.storage.from('job-photos').remove([photo_path]); // don't leave orphans
    throw new Error(error.message);
  }
}

export async function deleteEntry(entry: ReportEntry): Promise<void> {
  const { error } = await supabase.from('job_report_entries').delete().eq('id', entry.id);
  if (error) throw new Error(error.message);
  // Best effort: storage policies may not allow every role to delete the file.
  if (entry.photo_path) await supabase.storage.from('job-photos').remove([entry.photo_path]).catch(() => {});
}

export async function setEntryIncluded(entryId: string, included: boolean): Promise<void> {
  const { error } = await supabase.from('job_report_entries').update({ included }).eq('id', entryId);
  if (error) throw new Error(error.message);
}

/** Generates the PDF on the server and returns a signed URL (valid 1 h). */
export async function generateReportPdf(jobId: string, lang: 'en' | 'es'): Promise<string> {
  const { data, error } = await supabase.functions.invoke('job-report-pdf', { body: { job_id: jobId, lang } });
  if (error) throw await fnError(error);
  return (data as any).url as string;
}

// ── Admin ────────────────────────────────────────────────────────────────────

export async function reviewReport(
  reportId: string, adminId: string, decision: 'approved' | 'changes_requested', notes: string,
): Promise<void> {
  const { data, error } = await supabase.from('job_reports').update({
    status: decision, admin_notes: notes.trim() || null, reviewed_by: adminId, reviewed_at: new Date().toISOString(),
  }).eq('id', reportId).eq('status', 'submitted').select('id');
  if (error) throw new Error(error.message);
  if (!data?.length) throw new Error('Report is not waiting for review');
}
