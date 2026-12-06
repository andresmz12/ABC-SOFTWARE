/**
 * Company / independent — job field report.
 * Review what employees uploaded, add own entries, write the summary, preview the
 * PDF, send the report to the platform, then generate the invoice.
 */
import { useState, useCallback, useRef } from 'react';
import { View, Text, ScrollView, TouchableOpacity, TextInput, ActivityIndicator, Modal } from 'react-native';
import { useLocalSearchParams, useRouter, useFocusEffect } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { useAuthStore } from '@/store/authStore';
import { useLang } from '@/context/LanguageContext';
import { supabase } from '@/lib/supabase';
import { C, cardShadow } from '@/constants/theme';
import {
  REPORT_STATUS_META, deleteEntry, generateReportPdf, getAssignedEmployeeIds, getOrCreateReport,
  listEmployees, listEntries, saveSummary, setAssignments, setEntryIncluded, submitReport,
} from '@/lib/reportService';
import { openPdfFrom } from '@/lib/openPdf';
import { confirmAction, notify } from '@/lib/dialog';
import EntryCard from '@/components/report/EntryCard';
import AddEntryModal from '@/components/report/AddEntryModal';
import PhotoViewer from '@/components/report/PhotoViewer';
import type { Employee, JobReport, ReportEntry } from '@/types';

const F = { r: 'Inter_400Regular', s: 'Jakarta_600SemiBold', b: 'Jakarta_700Bold' };

export default function JobReportScreen() {
  const { jobId } = useLocalSearchParams<{ jobId: string }>();
  const router = useRouter();
  const { user } = useAuthStore();
  const { lang } = useLang();
  const es = lang === 'es';
  const isCompany = user?.role === 'company';

  const [job, setJob] = useState<any>(null);
  const [report, setReport] = useState<JobReport | null>(null);
  const [entries, setEntries] = useState<ReportEntry[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [assigned, setAssigned] = useState<string[]>([]);
  const [summary, setSummary] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [teamOpen, setTeamOpen] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [viewer, setViewer] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const summaryDirty = useRef(false); // don't overwrite unsaved typing when the list reloads

  const load = useCallback(async () => {
    if (!jobId || !user?.id) return;
    try {
      setError(null);
      const [{ data: j }, rep] = await Promise.all([
        supabase.from('job_requests').select('id, title, service_type, city, state, address, status, scheduled_date').eq('id', jobId).maybeSingle(),
        getOrCreateReport(jobId, user.id),
      ]);
      const [ents, ids, emps] = await Promise.all([
        listEntries(jobId),
        getAssignedEmployeeIds(jobId),
        isCompany ? listEmployees(user.id) : Promise.resolve([] as Employee[]),
      ]);
      setJob(j); setReport(rep); if (!summaryDirty.current) setSummary(rep.summary ?? '');
      setEntries(ents); setAssigned(ids); setEmployees(emps);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [jobId, user?.id, isCompany]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const editable = report?.status === 'draft' || report?.status === 'changes_requested';
  const included = entries.filter((e) => e.included);
  const statusMeta = report ? REPORT_STATUS_META[report.status] : null;
  const team = employees.filter((e) => assigned.includes(e.user_id));

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    try { await fn(); } catch (e: any) { notify(es ? 'Error' : 'Error', e.message); } finally { setBusy(null); }
  };

  const saveTeam = () => run('team', async () => {
    await setAssignments(jobId, user!.id, picked);
    setTeamOpen(false);
    await load();
  });

  const onSaveSummary = () => run('summary', async () => {
    if (!report) return;
    await saveSummary(report.id, summary);
    summaryDirty.current = false;
    notify(es ? 'Resumen guardado' : 'Summary saved');
  });

  const onPdf = () => run('pdf', () => openPdfFrom(async () => {
    if (report && editable && summary.trim() !== (report.summary ?? '')) await saveSummary(report.id, summary);
    return generateReportPdf(jobId, lang === 'es' ? 'es' : 'en');
  }));

  const onSubmit = () => {
    if (!report) return;
    if (included.length === 0) { notify(es ? 'Agrega al menos un registro al reporte' : 'Add at least one entry to the report'); return; }
    confirmAction(
      es ? 'Enviar reporte' : 'Send report',
      es ? 'Se enviará a la plataforma para su revisión y ya no podrás editarlo.' : 'It will be sent to the platform for review and you will not be able to edit it.',
      es ? 'Enviar' : 'Send', es ? 'Cancelar' : 'Cancel',
      () => run('submit', async () => {
        if (summary.trim() !== (report.summary ?? '')) await saveSummary(report.id, summary);
        await submitReport(report.id);
        summaryDirty.current = false;
        // The system builds the PDF (before/after comparison included) as soon as the report is sent.
        generateReportPdf(jobId, lang === 'es' ? 'es' : 'en').catch(() => {});
        await load();
      }),
    );
  };

  const onDelete = (e: ReportEntry) => confirmAction(
    es ? 'Eliminar' : 'Delete', es ? '¿Eliminar este registro?' : 'Delete this entry?',
    es ? 'Eliminar' : 'Delete', es ? 'Cancelar' : 'Cancel',
    () => run('del', async () => { await deleteEntry(e); await load(); }),
  );

  const canInvoice = job?.status === 'completed' && (report?.status === 'submitted' || report?.status === 'approved' || assigned.length === 0);

  const btn = (label: string, onPress: () => void, o: { solid?: boolean; color?: string; loading?: boolean; disabled?: boolean; icon?: any } = {}) => (
    <TouchableOpacity
      onPress={onPress} disabled={o.disabled || !!busy}
      style={{
        flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderRadius: 12, paddingVertical: 13, paddingHorizontal: 14,
        borderWidth: 1, borderColor: o.color ?? C.accent, backgroundColor: o.solid ? (o.color ?? C.accent) : 'transparent',
        opacity: o.disabled || (busy && !o.loading) ? 0.5 : 1, marginBottom: 10,
      }}
    >
      {o.loading ? <ActivityIndicator color={o.solid ? '#FFF' : o.color ?? C.accent} /> : (
        <>
          {o.icon && <Feather name={o.icon} size={16} color={o.solid ? '#FFF' : o.color ?? C.accent} />}
          <Text style={{ color: o.solid ? '#FFF' : o.color ?? C.accent, fontFamily: F.s, fontSize: 15 }}>{label}</Text>
        </>
      )}
    </TouchableOpacity>
  );

  return (
    <View style={{ flex: 1, backgroundColor: C.background }}>
      <View style={{ paddingHorizontal: 20, paddingTop: 56, paddingBottom: 14, backgroundColor: C.surface, borderBottomWidth: 1, borderBottomColor: C.line, flexDirection: 'row', alignItems: 'center' }}>
        <TouchableOpacity onPress={() => router.back()} style={{ marginRight: 12 }}>
          <Feather name="arrow-left" size={20} color={C.textPrimary} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={{ color: C.textPrimary, fontSize: 20, fontFamily: F.b }}>{es ? 'Reporte del trabajo' : 'Job report'}</Text>
          {!!job && <Text style={{ color: C.textMuted, fontSize: 12, fontFamily: F.r }} numberOfLines={1}>{job.title || [job.city, job.state].filter(Boolean).join(', ')}</Text>}
        </View>
        {statusMeta && (
          <View style={{ backgroundColor: `${statusMeta.color}22`, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 3 }}>
            <Text style={{ color: statusMeta.color, fontSize: 11, fontFamily: F.s }}>{es ? statusMeta.es : statusMeta.en}</Text>
          </View>
        )}
      </View>

      {loading ? (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator color={C.accent} /></View>
      ) : error || !report ? (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 }}>
          <Feather name="alert-circle" size={30} color={C.danger} />
          <Text style={{ color: C.textSecondary, textAlign: 'center', marginTop: 10, fontFamily: F.r }}>{error}</Text>
          <TouchableOpacity onPress={load} style={{ marginTop: 14 }}><Text style={{ color: C.accent, fontFamily: F.s }}>{es ? 'Reintentar' : 'Retry'}</Text></TouchableOpacity>
        </View>
      ) : (
        <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 56 }} keyboardShouldPersistTaps="handled">
          {report.status === 'changes_requested' && (
            <View style={{ backgroundColor: `${C.danger}15`, borderColor: `${C.danger}40`, borderWidth: 1, borderRadius: 12, padding: 12, marginBottom: 14 }}>
              <Text style={{ color: C.danger, fontFamily: F.s, fontSize: 13 }}>{es ? 'La plataforma pidió cambios' : 'The platform requested changes'}</Text>
              {!!report.admin_notes && <Text style={{ color: C.textPrimary, fontFamily: F.r, fontSize: 13, marginTop: 4 }}>{report.admin_notes}</Text>}
            </View>
          )}
          {report.status === 'submitted' && (
            <View style={{ backgroundColor: `${C.warning}18`, borderRadius: 12, padding: 12, marginBottom: 14 }}>
              <Text style={{ color: C.textPrimary, fontFamily: F.s, fontSize: 13 }}>{es ? 'Reporte enviado. Esperando revisión.' : 'Report sent. Waiting for review.'}</Text>
            </View>
          )}
          {report.status === 'approved' && (
            <View style={{ backgroundColor: `${C.success}18`, borderRadius: 12, padding: 12, marginBottom: 14 }}>
              <Text style={{ color: C.textPrimary, fontFamily: F.s, fontSize: 13 }}>{es ? 'Reporte aprobado. Ya puedes generar la factura.' : 'Report approved. You can now generate the invoice.'}</Text>
            </View>
          )}

          {/* Team */}
          {isCompany && (
            <View style={{ backgroundColor: C.surface, borderRadius: 14, ...cardShadow, borderWidth: 1, borderColor: C.line, padding: 14, marginBottom: 16 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                <Text style={{ color: C.textPrimary, fontFamily: F.s, fontSize: 15 }}>{es ? 'Equipo asignado' : 'Assigned team'}</Text>
                {editable && (
                  <TouchableOpacity onPress={() => { setPicked(assigned); setTeamOpen(true); }}>
                    <Text style={{ color: C.accent, fontFamily: F.s, fontSize: 13 }}>{es ? 'Gestionar' : 'Manage'}</Text>
                  </TouchableOpacity>
                )}
              </View>
              <Text style={{ color: team.length ? C.textSecondary : C.textMuted, fontFamily: F.r, fontSize: 13, marginTop: 6 }}>
                {team.length ? team.map((t) => t.full_name).join(', ') : (es ? 'Nadie asignado todavía.' : 'Nobody assigned yet.')}
              </Text>
            </View>
          )}

          {/* Entries */}
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
            <Text style={{ color: C.textPrimary, fontFamily: F.s, fontSize: 15 }}>
              {es ? 'Fotos y notas' : 'Photos & notes'} ({included.length}/{entries.length})
            </Text>
            {editable && job && ['accepted', 'in_progress', 'completed'].includes(job.status) && (
              <TouchableOpacity onPress={() => setAdding(true)} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                <Feather name="plus-circle" size={16} color={C.accent} />
                <Text style={{ color: C.accent, fontFamily: F.s, fontSize: 13 }}>{es ? 'Agregar' : 'Add'}</Text>
              </TouchableOpacity>
            )}
          </View>
          {entries.length === 0 && (
            <Text style={{ color: C.textMuted, fontFamily: F.r, fontSize: 13, marginBottom: 12 }}>
              {es ? 'Aún no hay registros. Tus empleados los verán aquí cuando suban fotos y notas.' : 'No entries yet. They will appear here when your employees upload photos and notes.'}
            </Text>
          )}
          {entries.map((e) => (
            <EntryCard
              key={e.id} entry={e} es={es} onOpenPhoto={setViewer}
              onToggleIncluded={editable ? (v) => run('inc', async () => { await setEntryIncluded(e.id, v); await load(); }) : undefined}
              onDelete={editable ? () => onDelete(e) : undefined}
            />
          ))}

          {/* Summary */}
          <Text style={{ color: C.textPrimary, fontFamily: F.s, fontSize: 15, marginTop: 6, marginBottom: 8 }}>{es ? 'Resumen del trabajo' : 'Work summary'}</Text>
          <TextInput
            value={summary} onChangeText={(v) => { summaryDirty.current = true; setSummary(v); }} editable={editable} multiline
 placeholderTextColor={C.textMuted}
            style={{ backgroundColor: C.surface, ...cardShadow, borderWidth: 1, borderColor: C.line, borderRadius: 12, padding: 12, minHeight: 100, textAlignVertical: 'top', color: C.textPrimary, fontFamily: F.r, fontSize: 14, marginBottom: 16 }}
          />

          {/* Actions */}
          {btn(es ? 'Ver PDF con fotos' : 'View PDF with photos', onPdf, { icon: 'file-text', loading: busy === 'pdf', disabled: included.length === 0 })}
          {editable && btn(es ? 'Guardar resumen' : 'Save summary', onSaveSummary, { loading: busy === 'summary' })}
          {editable && btn(es ? 'Enviar reporte a revisión' : 'Send report for review', onSubmit, { solid: true, icon: 'send', loading: busy === 'submit', disabled: included.length === 0 })}
          {canInvoice && btn(es ? 'Generar factura' : 'Generate invoice', () => router.push({ pathname: '/(provider)/invoice', params: { jobId } } as any), { solid: true, color: C.success, icon: 'file-text' })}
          {job?.status === 'completed' && !canInvoice && (
            <Text style={{ color: C.textMuted, fontSize: 12, fontFamily: F.r, textAlign: 'center' }}>
              {es ? 'Envía el reporte para poder generar la factura.' : 'Send the report to be able to generate the invoice.'}
            </Text>
          )}
        </ScrollView>
      )}

      <AddEntryModal
        visible={adding} jobId={jobId} es={es} authorId={user?.id ?? ''}
        authorName={isCompany ? (es ? 'Empresa' : 'Company') : (es ? 'Proveedor' : 'Provider')} authorRole="provider"
        onClose={() => setAdding(false)} onSaved={load}
      />
      <PhotoViewer url={viewer} onClose={() => setViewer(null)} />

      {/* Assign team */}
      <Modal visible={teamOpen} transparent animationType="slide" onRequestClose={() => setTeamOpen(false)}>
        <View style={{ flex: 1, backgroundColor: 'rgba(13,27,42,0.55)', justifyContent: 'flex-end' }}>
          <View style={{ backgroundColor: C.background, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, paddingBottom: 32, maxHeight: '80%' }}>
            <Text style={{ color: C.textPrimary, fontSize: 18, fontFamily: F.b, marginBottom: 12 }}>{es ? 'Asignar empleados' : 'Assign employees'}</Text>
            <ScrollView>
              {employees.filter((e) => e.status === 'active').length === 0 && (
                <View style={{ alignItems: 'center', paddingVertical: 20 }}>
                  <Text style={{ color: C.textMuted, fontFamily: F.r, textAlign: 'center', marginBottom: 12 }}>
                    {es ? 'Aún no tienes empleados activos.' : 'You have no active employees yet.'}
                  </Text>
                  <TouchableOpacity onPress={() => { setTeamOpen(false); router.push('/(provider)/team' as any); }}>
                    <Text style={{ color: C.accent, fontFamily: F.s }}>{es ? 'Crear empleados' : 'Create employees'}</Text>
                  </TouchableOpacity>
                </View>
              )}
              {employees.filter((e) => e.status === 'active').map((e) => {
                const on = picked.includes(e.user_id);
                return (
                  <TouchableOpacity
                    key={e.id} onPress={() => setPicked((p) => (on ? p.filter((x) => x !== e.user_id) : [...p, e.user_id]))}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: C.line }}
                  >
                    <Feather name={on ? 'check-square' : 'square'} size={20} color={on ? C.accent : C.textMuted} />
                    <View>
                      <Text style={{ color: C.textPrimary, fontFamily: F.s, fontSize: 14 }}>{e.full_name}</Text>
                      <Text style={{ color: C.textMuted, fontFamily: F.r, fontSize: 12 }}>{e.email}</Text>
                    </View>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
            <View style={{ flexDirection: 'row', gap: 10, marginTop: 14 }}>
              <TouchableOpacity onPress={() => setTeamOpen(false)} style={{ flex: 1, borderWidth: 1, borderColor: C.line, borderRadius: 12, paddingVertical: 13, alignItems: 'center' }}>
                <Text style={{ color: C.textSecondary, fontFamily: F.s }}>{es ? 'Cancelar' : 'Cancel'}</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={saveTeam} disabled={busy === 'team'} style={{ flex: 1, backgroundColor: C.accent, borderRadius: 12, paddingVertical: 13, alignItems: 'center', opacity: busy === 'team' ? 0.6 : 1 }}>
                <Text style={{ color: '#FFF', fontFamily: F.s }}>{es ? 'Guardar' : 'Save'}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}
