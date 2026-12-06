/** Employee — jobs assigned to me */
import { useState, useCallback } from 'react';
import { View, Text, FlatList, ActivityIndicator, TouchableOpacity, RefreshControl } from 'react-native';
import { useRouter, useFocusEffect } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { useAuthStore } from '@/store/authStore';
import { useLang } from '@/context/LanguageContext';
import { C, cardShadow } from '@/constants/theme';
import { listAssignedJobs } from '@/lib/reportService';

const F = { r: 'Inter_400Regular', s: 'Jakarta_600SemiBold', b: 'Jakarta_700Bold' };
const STATUS: Record<string, { en: string; es: string; color: string }> = {
  accepted:    { en: 'Scheduled',   es: 'Programado',  color: '#3B82F6' },
  in_progress: { en: 'In progress', es: 'En curso',    color: '#F59E0B' },
  completed:   { en: 'Completed',   es: 'Completado',  color: '#06D6A0' },
  cancelled:   { en: 'Cancelled',   es: 'Cancelado',   color: '#EF476F' },
};

export default function EmployeeHome() {
  const { user } = useAuthStore();
  const { lang } = useLang();
  const es = lang === 'es';
  const router = useRouter();
  const [jobs, setJobs] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!user?.id) return;
    try {
      setError(null);
      const rows = await listAssignedJobs(user.id);
      // active first (in progress, scheduled), then by date
      const order: Record<string, number> = { in_progress: 0, accepted: 1, completed: 2 };
      rows.sort((a: any, b: any) => (order[a.status] ?? 9) - (order[b.status] ?? 9) || String(a.scheduled_date).localeCompare(String(b.scheduled_date)));
      setJobs(rows);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [user?.id]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  return (
    <View style={{ flex: 1, backgroundColor: C.background }}>
      <View style={{ paddingHorizontal: 20, paddingTop: 56, paddingBottom: 16 }}>
        <Text style={{ color: C.textPrimary, fontSize: 28, fontFamily: F.b }}>{es ? 'Mis trabajos' : 'My Jobs'}</Text>
        <Text style={{ color: C.textSecondary, fontSize: 13, fontFamily: F.r, marginTop: 4 }}>
          {es ? 'Trabajos que tu empresa te asignó' : 'Jobs your company assigned to you'}
        </Text>
      </View>
      {loading ? (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator color={C.accent} /></View>
      ) : (
        <FlatList
          data={jobs}
          keyExtractor={(j) => j.id}
          contentContainerStyle={{ padding: 16, paddingTop: 0, flexGrow: 1 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} />}
          ListEmptyComponent={
            <View style={{ alignItems: 'center', marginTop: 60, paddingHorizontal: 24 }}>
              <Feather name={error ? 'alert-circle' : 'briefcase'} size={34} color={error ? C.danger : C.textMuted} />
              <Text style={{ color: C.textMuted, textAlign: 'center', marginTop: 12, fontFamily: F.r, lineHeight: 20 }}>
                {error ?? (es ? 'Aún no tienes trabajos asignados. Tu empresa te asignará uno pronto.' : 'No jobs assigned yet. Your company will assign one soon.')}
              </Text>
            </View>
          }
          renderItem={({ item }) => {
            const st = STATUS[item.status] ?? STATUS.accepted;
            const svc = item.service_type === 'commercial' ? (es ? 'Limpieza comercial' : 'Commercial cleaning') : (es ? 'Limpieza residencial' : 'Residential cleaning');
            return (
              <TouchableOpacity
                onPress={() => router.push({ pathname: '/(employee)/job', params: { jobId: item.id } } as any)}
                activeOpacity={0.85}
                style={{ backgroundColor: C.surface, borderRadius: 16, ...cardShadow, borderWidth: 1, borderColor: C.line, padding: 16, marginBottom: 12 }}
              >
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                  <Text style={{ color: C.textPrimary, fontSize: 16, fontFamily: F.s }}>{item.title || svc}</Text>
                  <View style={{ backgroundColor: `${st.color}22`, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 3 }}>
                    <Text style={{ color: st.color, fontSize: 11, fontFamily: F.s }}>{es ? st.es : st.en}</Text>
                  </View>
                </View>
                <Text style={{ color: C.textSecondary, fontSize: 13, fontFamily: F.r }}>
                  {[item.address, item.city].filter(Boolean).join(', ')}
                </Text>
                <Text style={{ color: C.textMuted, fontSize: 12, fontFamily: F.r, marginTop: 4 }}>
                  {String(item.scheduled_date).slice(0, 10)} · {item.scheduled_time ?? ''}
                </Text>
              </TouchableOpacity>
            );
          }}
        />
      )}
    </View>
  );
}
