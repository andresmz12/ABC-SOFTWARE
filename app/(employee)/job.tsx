/**
 * Employee — job detail + field report.
 * Upload before/progress/after photos and notes. Everything goes to the company,
 * which reviews it before sending the report to the platform.
 */
import { useState, useCallback } from 'react';
import { View, Text, ScrollView, TouchableOpacity, ActivityIndicator } from 'react-native';
import { useLocalSearchParams, useRouter, useFocusEffect } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { useAuthStore } from '@/store/authStore';
import { useLang } from '@/context/LanguageContext';
import { supabase } from '@/lib/supabase';
import { C, cardShadow } from '@/constants/theme';
import { deleteEntry, getReport, listEntries } from '@/lib/reportService';
import { confirmAction, notify } from '@/lib/dialog';
import EntryCard from '@/components/report/EntryCard';
import AddEntryModal from '@/components/report/AddEntryModal';
import PhotoViewer from '@/components/report/PhotoViewer';
import type { EntryKind, JobReport, ReportEntry } from '@/types';

const F = { r: 'Inter_400Regular', s: 'Jakarta_600SemiBold', b: 'Jakarta_700Bold' };

export default function EmployeeJob() {
  const { jobId } = useLocalSearchParams<{ jobId: string }>();
  const router = useRouter();
  const { user } = useAuthStore();
  const { lang } = useLang();
  const es = lang === 'es';

  const [job, setJob] = useState<any>(null);
  const [entries, setEntries] = useState<ReportEntry[]>([]);
  const [report, setReport] = useState<JobReport | null>(null);
  const [name, setName] = useState('');
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState<EntryKind | null>(null);
  const [viewer, setViewer] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!jobId || !user?.id) return;
    try {
      const [{ data: j }, es_, rep, { data: me }] = await Promise.all([
        supabase.from('job_requests').select('*').eq('id', jobId).maybeSingle(),
        listEntries(jobId),
        getReport(jobId),
        supabase.from('employees').select('full_name').eq('user_id', user.id).maybeSingle(),
      ]);
      setJob(j); setEntries(es_); setReport(rep); setName(me?.full_name ?? '');
    } catch (e: any) {
      notify('Error', e.message);
    } finally {
      setLoading(false);
    }
  }, [jobId, user?.id]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const locked = report?.status === 'submitted' || report?.status === 'approved';
  const canWork = !!job && ['accepted', 'in_progress', 'completed'].includes(job.status) && !locked;

  const onDelete = (e: ReportEntry) => confirmAction(
    es ? 'Eliminar' : 'Delete', es ? '¿Eliminar este registro?' : 'Delete this entry?',
    es ? 'Eliminar' : 'Delete', es ? 'Cancelar' : 'Cancel',
    async () => { try { await deleteEntry(e); load(); } catch (err: any) { notify('Error', err.message); } },
  );

  const photoCount = (k: EntryKind) => entries.filter((e) => e.kind === k && !!e.photo_path).length;
  const beforeDone = photoCount('before') > 0;
  const afterDone = photoCount('after') > 0;
  const steps = [
    { kind: 'before' as EntryKind,   icon: 'sunrise',      en: 'Before photos',  es: 'Fotos de antes',   color: '#3B82F6', count: photoCount('before'),   done: beforeDone, locked: false, current: !beforeDone, optional: false },
    { kind: 'progress' as EntryKind, icon: 'activity',     en: 'During the job', es: 'Durante el trabajo', color: '#0B3A75', count: photoCount('progress'), done: photoCount('progress') > 0, locked: !beforeDone, current: false, optional: true },
    { kind: 'after' as EntryKind,    icon: 'check-circle', en: 'After photos',   es: 'Fotos de después', color: '#06D6A0', count: photoCount('after'),    done: afterDone, locked: !beforeDone, current: beforeDone && !afterDone, optional: false },
  ];

  const mine = entries.filter((e) => e.author_id === user?.id);

  return (
    <View style={{ flex: 1, backgroundColor: C.background }}>
      <View style={{ paddingHorizontal: 20, paddingTop: 56, paddingBottom: 14, backgroundColor: C.surface, borderBottomWidth: 1, borderBottomColor: C.line, flexDirection: 'row', alignItems: 'center' }}>
        <TouchableOpacity onPress={() => router.back()} style={{ marginRight: 12 }}>
          <Feather name="arrow-left" size={20} color={C.textPrimary} />
        </TouchableOpacity>
        <Text style={{ flex: 1, color: C.textPrimary, fontSize: 20, fontFamily: F.b }} numberOfLines={1}>
          {job?.title || (es ? 'Trabajo' : 'Job')}
        </Text>
      </View>

      {loading ? (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator color={C.accent} /></View>
      ) : !job ? (
        <Text style={{ textAlign: 'center', marginTop: 60, color: C.textMuted, fontFamily: F.r }}>
          {es ? 'Trabajo no disponible.' : 'Job not available.'}
        </Text>
      ) : (
        <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 48 }}>
          <View style={{ backgroundColor: C.surface, borderRadius: 14, ...cardShadow, borderWidth: 1, borderColor: C.line, padding: 14, marginBottom: 14 }}>
            <Row icon="map-pin" text={[job.address, job.city, job.state].filter(Boolean).join(', ')} />
            <Row icon="calendar" text={`${String(job.scheduled_date).slice(0, 10)} ${job.scheduled_time ?? ''}`} />
            {!!job.estimated_hours && <Row icon="clock" text={`${job.estimated_hours} h`} />}
            {!!job.description && <Row icon="file-text" text={job.description} />}
          </View>

          {locked ? (
            <View style={{ backgroundColor: `${C.warning}18`, borderRadius: 12, padding: 12, marginBottom: 14 }}>
              <Text style={{ color: C.textPrimary, fontFamily: F.s, fontSize: 13 }}>
                {es ? 'El reporte ya fue enviado por tu empresa.' : 'Your company already sent this report.'}
              </Text>
              <Text style={{ color: C.textSecondary, fontFamily: F.r, fontSize: 12, marginTop: 2 }}>
                {es ? 'Ya no se pueden agregar ni borrar registros.' : 'Entries can no longer be added or removed.'}
              </Text>
            </View>
          ) : canWork ? (
            <>
              <Text style={{ color: C.textPrimary, fontFamily: F.s, fontSize: 15, marginBottom: 10 }}>
                {es ? 'Pasos del trabajo' : 'Job steps'}
              </Text>
              {steps.map((st, i) => {
                const locked_ = st.locked;
                return (
                  <TouchableOpacity
                    key={st.kind} disabled={locked_} onPress={() => setAdding(st.kind)} activeOpacity={0.85}
                    style={{
                      flexDirection: 'row', alignItems: 'center', backgroundColor: C.surface, borderRadius: 14, borderWidth: 1,
                      borderColor: st.done ? C.success : st.current ? st.color : C.line, padding: 14, marginBottom: 10, opacity: locked_ ? 0.5 : 1,
                    }}
                  >
                    <View style={{ width: 38, height: 38, borderRadius: 19, backgroundColor: st.done ? `${C.success}20` : `${st.color}20`, alignItems: 'center', justifyContent: 'center', marginRight: 12 }}>
                      <Feather name={(st.done ? 'check' : st.icon) as any} size={18} color={st.done ? C.success : st.color} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={{ color: C.textPrimary, fontFamily: F.s, fontSize: 14 }}>{i + 1}. {es ? st.es : st.en}</Text>
                      <Text style={{ color: C.textMuted, fontFamily: F.r, fontSize: 12, marginTop: 2 }}>
                        {locked_
                          ? (es ? 'Primero sube las fotos de antes' : 'Upload the before photos first')
                          : st.done
                          ? (es ? `${st.count} foto(s) subida(s) — toca para agregar más` : `${st.count} photo(s) uploaded — tap to add more`)
                          : st.optional
                          ? (es ? 'Opcional' : 'Optional')
                          : (es ? 'Requerido — toca para subir' : 'Required — tap to upload')}
                      </Text>
                    </View>
                    {!locked_ && <Feather name="camera" size={18} color={st.color} />}
                  </TouchableOpacity>
                );
              })}
              {beforeDone && afterDone && (
                <View style={{ backgroundColor: `${C.success}18`, borderRadius: 12, padding: 12, marginBottom: 10 }}>
                  <Text style={{ color: C.textPrimary, fontFamily: F.s, fontSize: 13 }}>
                    {es ? '¡Listo! Antes y después subidos.' : 'Done! Before and after uploaded.'}
                  </Text>
                  <Text style={{ color: C.textSecondary, fontFamily: F.r, fontSize: 12, marginTop: 2 }}>
                    {es ? 'Tu empresa revisa y envía el reporte en PDF con las fotos de antes y después.' : 'Your company reviews it and sends the PDF report with the before and after photos.'}
                  </Text>
                </View>
              )}
              <View style={{ flexDirection: 'row', gap: 10, marginBottom: 20 }}>
                {([
                  { kind: 'issue' as EntryKind, icon: 'alert-triangle', en: 'Report an issue', es: 'Reportar un problema', color: '#EF476F' },
                  { kind: 'note' as EntryKind, icon: 'file-text', en: 'Add a note', es: 'Agregar nota', color: '#9AAAB8' },
                ]).map((q) => (
                  <TouchableOpacity
                    key={q.kind} onPress={() => setAdding(q.kind)} activeOpacity={0.85}
                    style={{ flex: 1, backgroundColor: C.surface, borderRadius: 14, ...cardShadow, borderWidth: 1, borderColor: C.line, paddingVertical: 12, alignItems: 'center' }}
                  >
                    <Feather name={q.icon as any} size={18} color={q.color} />
                    <Text style={{ color: C.textPrimary, fontFamily: F.s, fontSize: 12, marginTop: 4 }}>{es ? q.es : q.en}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            </>
          ) : null}

          <Text style={{ color: C.textPrimary, fontFamily: F.s, fontSize: 15, marginBottom: 10 }}>
            {es ? 'Mis registros' : 'My entries'} ({mine.length})
          </Text>
          {mine.length === 0 && (
            <Text style={{ color: C.textMuted, fontFamily: F.r, fontSize: 13 }}>
              {es ? 'Todavía no has subido nada.' : 'You have not uploaded anything yet.'}
            </Text>
          )}
          {mine.map((e) => (
            <EntryCard key={e.id} entry={e} es={es} onOpenPhoto={setViewer} onDelete={locked ? undefined : () => onDelete(e)} />
          ))}
        </ScrollView>
      )}

      <AddEntryModal
        visible={!!adding} jobId={jobId} es={es} defaultKind={adding ?? undefined}
        authorId={user?.id ?? ''} authorName={name} authorRole="employee"
        onClose={() => setAdding(null)} onSaved={load}
      />
      <PhotoViewer url={viewer} onClose={() => setViewer(null)} />
    </View>
  );
}

function Row({ icon, text }: { icon: any; text: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginBottom: 8 }}>
      <Feather name={icon} size={15} color={C.textMuted} style={{ marginTop: 2 }} />
      <Text style={{ flex: 1, color: C.textPrimary, fontSize: 14, fontFamily: F.r, lineHeight: 20 }}>{text}</Text>
    </View>
  );
}
