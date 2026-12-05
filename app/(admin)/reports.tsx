/**
 * Admin — Job field reports sent by companies.
 * Review photos/notes, open the PDF, approve or ask for changes.
 */
import { useState, useCallback } from 'react';
import { View, Text, FlatList, ActivityIndicator, TouchableOpacity, Modal, ScrollView, TextInput } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { useAuthStore } from '@/store/authStore';
import { useLang } from '@/context/LanguageContext';
import { supabase } from '@/lib/supabase';
import { C } from '@/constants/theme';
import { REPORT_STATUS_META, generateReportPdf, listEntries, reviewReport } from '@/lib/reportService';
import { openPdfFrom } from '@/lib/openPdf';
import { notify, confirmAction } from '@/lib/dialog';
import EntryCard from '@/components/report/EntryCard';
import PhotoViewer from '@/components/report/PhotoViewer';
import type { JobReport, ReportEntry } from '@/types';

type Filter = 'submitted' | 'approved' | 'changes_requested' | 'all';
const FILTERS: { key: Filter; en: string; es: string }[] = [
  { key: 'submitted',         en: 'To review',  es: 'Por revisar' },
  { key: 'approved',          en: 'Approved',   es: 'Aprobados' },
  { key: 'changes_requested', en: 'Changes',    es: 'Con cambios' },
  { key: 'all',               en: 'All',        es: 'Todos' },
];
const F = { r: 'Inter_400Regular', s: 'Inter_600SemiBold', b: 'Inter_700Bold' };

interface Row extends JobReport { job?: any; provider_name?: string }

export default function AdminReports() {
  const { user } = useAuthStore();
  const { lang } = useLang();
  const es = lang === 'es';
  const router = useRouter();

  const [filter, setFilter] = useState<Filter>('submitted');
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [sel, setSel] = useState<Row | null>(null);
  const [entries, setEntries] = useState<ReportEntry[]>([]);
  const [team, setTeam] = useState<string[]>([]);
  const [notes, setNotes] = useState('');
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [viewer, setViewer] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    let q = supabase.from('job_reports')
      .select('*, job:job_request_id(title, service_type, city, state, address)')
      .neq('status', 'draft').order('submitted_at', { ascending: false });
    if (filter !== 'all') q = q.eq('status', filter);
    const { data, error } = await q;
    if (error) console.warn('[AdminReports]', error.message);
    const list = (data ?? []) as Row[];
    const ids = [...new Set(list.map((r) => r.provider_id))];
    if (ids.length) {
      const [c, i] = await Promise.all([
        supabase.from('companies').select('user_id, company_name').in('user_id', ids),
        supabase.from('independents').select('user_id, full_name').in('user_id', ids),
      ]);
      const names = new Map<string, string>();
      (c.data ?? []).forEach((x: any) => names.set(x.user_id, x.company_name));
      (i.data ?? []).forEach((x: any) => names.set(x.user_id, x.full_name));
      list.forEach((r) => { r.provider_name = names.get(r.provider_id); });
    }
    setRows(list);
    setLoading(false);
  }, [filter]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const open = async (r: Row) => {
    try {
      setSel(r); setNotes(''); setAsking(false); setEntries([]); setTeam([]);
      const [ents, { data: asg }] = await Promise.all([
        listEntries(r.job_request_id),
        supabase.from('job_assignments').select('employee_id').eq('job_request_id', r.job_request_id),
      ]);
      setEntries(ents);
      const ids = (asg ?? []).map((a: any) => a.employee_id);
      if (ids.length) {
        const { data: emps } = await supabase.from('employees').select('full_name').in('user_id', ids);
        setTeam((emps ?? []).map((e: any) => e.full_name));
      }
    } catch (e: any) { notify('Error', e.message); }
  };

  const decide = (decision: 'approved' | 'changes_requested') => {
    if (!sel) return;
    if (decision === 'changes_requested' && !notes.trim()) { notify(es ? 'Escribe qué debe corregir la empresa' : 'Write what the company should fix'); return; }
    const go = async () => {
      setBusy('decide');
      try { await reviewReport(sel.id, user!.id, decision, notes); setSel(null); await load(); }
      catch (e: any) { notify('Error', e.message); }
      finally { setBusy(null); }
    };
    if (decision === 'approved') {
      confirmAction(es ? 'Aprobar reporte' : 'Approve report', es ? 'La empresa podrá generar la factura.' : 'The company will be able to generate the invoice.', es ? 'Aprobar' : 'Approve', es ? 'Cancelar' : 'Cancel', go);
    } else go();
  };

  const onPdf = async () => {
    if (!sel) return;
    setBusy('pdf');
    try { await openPdfFrom(() => generateReportPdf(sel.job_request_id, lang === 'es' ? 'es' : 'en')); }
    catch (e: any) { notify('Error', e.message); }
    finally { setBusy(null); }
  };

  const included = entries.filter((e) => e.included);

  return (
    <View style={{ flex: 1, backgroundColor: C.background }}>
      <View style={{ paddingHorizontal: 20, paddingTop: 56, paddingBottom: 12, backgroundColor: C.surface, borderBottomWidth: 1, borderBottomColor: C.line }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 12 }}>
          <TouchableOpacity onPress={() => router.back()} style={{ marginRight: 12 }}><Feather name="arrow-left" size={20} color={C.textPrimary} /></TouchableOpacity>
          <Text style={{ color: C.textPrimary, fontSize: 22, fontFamily: F.b }}>{es ? 'Reportes de trabajo' : 'Job reports'}</Text>
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          {FILTERS.map((f) => (
            <TouchableOpacity key={f.key} onPress={() => setFilter(f.key)} style={{ paddingHorizontal: 14, paddingVertical: 7, borderRadius: 20, marginRight: 8, backgroundColor: f.key === filter ? C.accent : C.surface2 }}>
              <Text style={{ color: f.key === filter ? '#FFF' : C.textSecondary, fontSize: 13, fontFamily: F.s }}>{es ? f.es : f.en}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      </View>

      {loading ? (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator color={C.accent} /></View>
      ) : (
        <FlatList
          data={rows} keyExtractor={(r) => r.id} contentContainerStyle={{ padding: 16, flexGrow: 1 }}
          ListEmptyComponent={<Text style={{ color: C.textMuted, textAlign: 'center', marginTop: 60, fontFamily: F.r }}>{es ? 'No hay reportes en esta vista.' : 'No reports in this view.'}</Text>}
          renderItem={({ item }) => {
            const m = REPORT_STATUS_META[item.status];
            return (
              <TouchableOpacity onPress={() => open(item)} style={{ backgroundColor: C.surface, borderRadius: 14, borderWidth: 1, borderColor: C.line, padding: 14, marginBottom: 10 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <Text style={{ color: C.textPrimary, fontSize: 14, fontFamily: F.s, flex: 1 }} numberOfLines={1}>{item.provider_name || '—'}</Text>
                  <View style={{ backgroundColor: `${m.color}22`, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 3 }}>
                    <Text style={{ color: m.color, fontSize: 11, fontFamily: F.s }}>{es ? m.es : m.en}</Text>
                  </View>
                </View>
                <Text style={{ color: C.textMuted, fontSize: 12, fontFamily: F.r, marginTop: 4 }} numberOfLines={1}>
                  {item.job?.title || [item.job?.city, item.job?.state].filter(Boolean).join(', ')} · {item.submitted_at ? new Date(item.submitted_at).toLocaleDateString(es ? 'es-CO' : 'en-US') : ''}
                </Text>
              </TouchableOpacity>
            );
          }}
        />
      )}

      <Modal visible={!!sel} animationType="slide" onRequestClose={() => setSel(null)}>
        <View style={{ flex: 1, backgroundColor: C.background }}>
          <View style={{ paddingHorizontal: 20, paddingTop: 56, paddingBottom: 14, backgroundColor: C.surface, borderBottomWidth: 1, borderBottomColor: C.line, flexDirection: 'row', alignItems: 'center' }}>
            <TouchableOpacity onPress={() => setSel(null)} style={{ marginRight: 12 }}><Feather name="x" size={22} color={C.textPrimary} /></TouchableOpacity>
            <View style={{ flex: 1 }}>
              <Text style={{ color: C.textPrimary, fontSize: 18, fontFamily: F.b }} numberOfLines={1}>{sel?.provider_name || (es ? 'Reporte' : 'Report')}</Text>
              <Text style={{ color: C.textMuted, fontSize: 12, fontFamily: F.r }} numberOfLines={1}>{sel?.job?.title || [sel?.job?.address, sel?.job?.city].filter(Boolean).join(', ')}</Text>
            </View>
          </View>
          {sel && (
            <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 56 }} keyboardShouldPersistTaps="handled">
              {team.length > 0 && <Text style={{ color: C.textSecondary, fontFamily: F.r, fontSize: 13, marginBottom: 10 }}>{es ? 'Equipo: ' : 'Team: '}{team.join(', ')}</Text>}
              <Text style={{ color: C.textPrimary, fontFamily: F.s, fontSize: 14, marginBottom: 6 }}>{es ? 'Resumen' : 'Summary'}</Text>
              <Text style={{ color: sel.summary ? C.textPrimary : C.textMuted, fontFamily: F.r, fontSize: 14, lineHeight: 20, marginBottom: 16 }}>{sel.summary || (es ? 'Sin resumen.' : 'No summary.')}</Text>

              <Text style={{ color: C.textPrimary, fontFamily: F.s, fontSize: 14, marginBottom: 8 }}>{es ? 'Fotos y notas' : 'Photos & notes'} ({included.length})</Text>
              {included.map((e) => <EntryCard key={e.id} entry={e} es={es} onOpenPhoto={setViewer} />)}

              {sel.status === 'submitted' && asking && (
                <TextInput
                  value={notes} onChangeText={setNotes} multiline
                  placeholder={es ? 'Qué debe corregir o agregar la empresa' : 'What the company should fix or add'} placeholderTextColor={C.textMuted}
                  style={{ backgroundColor: C.surface, borderWidth: 1, borderColor: C.line, borderRadius: 12, padding: 12, minHeight: 80, textAlignVertical: 'top', color: C.textPrimary, fontFamily: F.r, marginTop: 6 }}
                />
              )}

              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 16 }}>
                <TouchableOpacity onPress={onPdf} disabled={!!busy} style={{ flex: 1, minWidth: 130, borderWidth: 1, borderColor: C.accent2, borderRadius: 12, paddingVertical: 13, alignItems: 'center', opacity: busy ? 0.5 : 1 }}>
                  {busy === 'pdf' ? <ActivityIndicator color={C.accent2} /> : <Text style={{ color: C.accent2, fontFamily: F.s }}>{es ? 'Ver PDF' : 'View PDF'}</Text>}
                </TouchableOpacity>
                {sel.status === 'submitted' && !asking && (
                  <>
                    <TouchableOpacity onPress={() => setAsking(true)} disabled={!!busy} style={{ flex: 1, minWidth: 130, borderWidth: 1, borderColor: C.danger, borderRadius: 12, paddingVertical: 13, alignItems: 'center' }}>
                      <Text style={{ color: C.danger, fontFamily: F.s }}>{es ? 'Pedir cambios' : 'Request changes'}</Text>
                    </TouchableOpacity>
                    <TouchableOpacity onPress={() => decide('approved')} disabled={!!busy} style={{ flex: 1, minWidth: 130, backgroundColor: C.success, borderRadius: 12, paddingVertical: 13, alignItems: 'center', opacity: busy ? 0.5 : 1 }}>
                      <Text style={{ color: '#FFF', fontFamily: F.s }}>{es ? 'Aprobar' : 'Approve'}</Text>
                    </TouchableOpacity>
                  </>
                )}
                {sel.status === 'submitted' && asking && (
                  <>
                    <TouchableOpacity onPress={() => setAsking(false)} style={{ flex: 1, minWidth: 130, borderWidth: 1, borderColor: C.line, borderRadius: 12, paddingVertical: 13, alignItems: 'center' }}>
                      <Text style={{ color: C.textSecondary, fontFamily: F.s }}>{es ? 'Cancelar' : 'Cancel'}</Text>
                    </TouchableOpacity>
                    <TouchableOpacity onPress={() => decide('changes_requested')} disabled={!!busy} style={{ flex: 1, minWidth: 130, backgroundColor: C.danger, borderRadius: 12, paddingVertical: 13, alignItems: 'center', opacity: busy ? 0.5 : 1 }}>
                      <Text style={{ color: '#FFF', fontFamily: F.s }}>{es ? 'Enviar' : 'Send'}</Text>
                    </TouchableOpacity>
                  </>
                )}
              </View>
            </ScrollView>
          )}
          <PhotoViewer url={viewer} onClose={() => setViewer(null)} />
        </View>
      </Modal>
    </View>
  );
}
