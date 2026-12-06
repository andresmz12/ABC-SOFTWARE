import { useState, useEffect } from 'react';
import { View, Text, TouchableOpacity, Modal, Alert, ActivityIndicator, ScrollView, KeyboardAvoidingView, Platform } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { useShallow } from 'zustand/react/shallow';
import { useAuthStore } from '@/store/authStore';
import { useJobStore } from '@/store/jobStore';
import { useLang } from '@/context/LanguageContext';
import { applyToJob, fetchPublicBids, updateMyBid, type PublicBid } from '@/lib/jobService';
import { formatUSD, formatCOP } from '@/lib/countryData';
import { supabase } from '@/lib/supabase';
import Input from '@/components/ui/Input';
import { C, cardShadow } from '@/constants/theme';
import type { JobRequest } from '@/types';

/** Format a bid amount as the user types, using the same thousand-separator
 *  convention as the budget input (dots for Colombia, commas for USA). */
function formatBidInput(val: string, isColombia: boolean): string {
  const num = val.replace(/\D/g, '');
  if (!num) return '';
  return isColombia
    ? num.replace(/\B(?=(\d{3})+(?!\d))/g, '.')
    : num.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}


export default function JobDetail() {
  const { jobId } = useLocalSearchParams<{ jobId: string }>();
  const router = useRouter();
  const { user } = useAuthStore();
  const { fetchMyJobs } = useJobStore(useShallow((s) => ({ fetchMyJobs: s.fetchMyJobs })));
  const { lang } = useLang();
  const es = lang === 'es';
  const isColombia = user?.country === 'colombia';

  const [job, setJob] = useState<JobRequest | null>(null);
  const [loadingJob, setLoadingJob] = useState(true);
  const [modalVisible, setModalVisible] = useState(false);
  const [bidAmount, setBidAmount] = useState('');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [applied, setApplied] = useState(false);
  const [bids, setBids] = useState<PublicBid[]>([]);
  const [editingBid, setEditingBid] = useState(false);

  useEffect(() => {
    if (!jobId) return;
    (async () => {
      try {
        const { data } = await supabase.from('job_requests').select('*').eq('id', jobId).single();
        setJob(data ?? null);
        if (data && user?.id) {
          const { data: existing } = await supabase
            .from('job_applications')
            .select('id')
            .eq('job_request_id', jobId)
            .eq('provider_id', user.id)
            .maybeSingle();
          if (existing) setApplied(true);
          setBids(await fetchPublicBids(jobId));
        }
      } finally {
        setLoadingJob(false);
      }
    })();
  }, [jobId]);

  const handleApply = async () => {
    if (!bidAmount.trim()) {
      Alert.alert(
        es ? 'Monto requerido' : 'Bid required',
        es ? 'Ingresa tu oferta de precio.' : 'Please enter your bid amount.',
      );
      return;
    }
    const amount = parseInt(bidAmount.replace(/\D/g, ''), 10);
    if (isNaN(amount) || amount <= 0) {
      Alert.alert(
        es ? 'Monto inválido' : 'Invalid amount',
        es ? 'Ingresa un número válido mayor a 0.' : 'Please enter a valid amount greater than 0.',
      );
      return;
    }
    if (!job || !user) return;

    setSubmitting(true);
    try {
      if (editingBid) {
        await updateMyBid(job.id, amount, message.trim() || undefined);
      } else {
        await applyToJob({
          jobId: job.id,
          providerId: user.id,
          providerType: user.role as 'company' | 'independent',
          bidAmount: amount,
          currency: isColombia ? 'cop' : 'usd',
          message,
        });
      }
      setApplied(true);
      setModalVisible(false);
      setEditingBid(false);
      setBids(await fetchPublicBids(job.id));
      if (user?.id) fetchMyJobs(user.id); // refresh store so home feed shows Applied badge
      Alert.alert(
        editingBid ? (es ? 'Oferta actualizada' : 'Offer updated') : (es ? '¡Oferta enviada!' : 'Offer sent!'),
        es ? 'El cliente verá tu oferta.' : 'The client will see your offer.',
      );
    } catch (e: any) {
      Alert.alert('Error', e.message ?? 'Failed to submit.');
    } finally {
      setSubmitting(false);
    }
  };

  if (loadingJob) {
    return (
      <View style={{ flex: 1, backgroundColor: C.background, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator color={C.accent} size="large" />
      </View>
    );
  }

  if (!job) {
    return (
      <View style={{ flex: 1, backgroundColor: C.background }}>
        <TouchableOpacity onPress={() => router.back()} style={{ padding: 20, flexDirection: 'row', alignItems: 'center' }}>
          <Feather name="arrow-left" size={20} color={C.textSecondary} />
          <Text style={{ color: C.textSecondary, fontSize: 14, fontFamily: 'Inter_400Regular', marginLeft: 8 }}>{es ? 'Volver' : 'Back'}</Text>
        </TouchableOpacity>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <Feather name="alert-circle" size={40} color={C.textMuted} />
          <Text style={{ color: C.textSecondary, fontSize: 15, fontFamily: 'Inter_400Regular', marginTop: 12 }}>
            {es ? 'Trabajo no encontrado' : 'Job not found'}
          </Text>
        </View>
      </View>
    );
  }

  const isCommercial = job.service_type === 'commercial';
  const isNotEligible = job.service_type === 'commercial' && user?.role === 'independent';
  const isJobClosed = job.status !== 'open';
  const accentColor = isCommercial ? C.accent2 : C.accent;
  const location = isColombia
    ? `${(job as any).county ? (job as any).county + ', ' : ''}${job.city}`
    : `${job.city}, ${job.state}`;

  const budgetText = job.budget_usd
    ? formatUSD(job.budget_usd)
    : job.budget_cop
    ? formatCOP(job.budget_cop)
    : null;
  const budgetValue = job.budget_usd ?? job.budget_cop ?? null;
  const fmtBid = (b: { bid_amount_usd: number | null; bid_amount_cop: number | null }) =>
    b.bid_amount_usd != null ? formatUSD(b.bid_amount_usd) : b.bid_amount_cop != null ? formatCOP(b.bid_amount_cop) : '—';
  const myBid = bids.find((b) => b.is_mine) ?? null;
  const canEditMyBid = !!myBid && myBid.status === 'pending' && !isJobClosed;
  const openBidModal = (editing: boolean) => {
    setEditingBid(editing);
    setBidAmount(editing && myBid ? formatBidInput(String(Math.round(myBid.bid_amount_usd ?? myBid.bid_amount_cop ?? 0)), isColombia) : '');
    setMessage(editing && myBid?.message ? myBid.message : '');
    setModalVisible(true);
  };

  return (
    <View style={{ flex: 1, backgroundColor: C.background }}>
      <ScrollView contentContainerStyle={{ paddingBottom: 120 }} showsVerticalScrollIndicator={false}>
        <TouchableOpacity
          onPress={() => router.back()}
          style={{ padding: 20, flexDirection: 'row', alignItems: 'center' }}
        >
          <Feather name="arrow-left" size={20} color={C.textSecondary} />
          <Text style={{ color: C.textSecondary, fontSize: 14, fontFamily: 'Inter_400Regular', marginLeft: 8 }}>
            {es ? 'Volver' : 'Back'}
          </Text>
        </TouchableOpacity>

        {/* Job card */}
        <View style={{
          marginHorizontal: 20,
          backgroundColor: C.surface,
          borderRadius: 20,
          overflow: 'hidden',
          borderLeftWidth: 4,
          borderLeftColor: accentColor,
          marginBottom: 16,
          borderWidth: 1,
          borderColor: C.line,
        }}>
          <View style={{ padding: 20 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 12 }}>
              <Text style={{ color: C.textPrimary, fontSize: 20, fontFamily: 'Jakarta_700Bold', flex: 1, marginRight: 8 }}>
                {(job as any).title ?? (isCommercial ? (es ? 'Limpieza Comercial' : 'Commercial Cleaning') : (es ? 'Limpieza Residencial' : 'Residential Cleaning'))}
              </Text>
            </View>

            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 12 }}>
              <View style={{
                backgroundColor: '#E8F0FB',
                paddingHorizontal: 10,
                paddingVertical: 4,
                borderRadius: 20,
                borderWidth: 1,
                borderColor: accentColor,
              }}>
                <Text style={{ color: accentColor, fontSize: 12, fontFamily: 'Jakarta_600SemiBold' }}>
                  {isCommercial ? (es ? 'Comercial' : 'Commercial') : (es ? 'Residencial' : 'Residential')}
                </Text>
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <Feather name="map-pin" size={12} color={C.textMuted} style={{ marginRight: 4 }} />
                <Text style={{ color: C.textSecondary, fontSize: 13, fontFamily: 'Inter_400Regular' }}>{location}</Text>
              </View>
            </View>

            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              {budgetText && (
                <View style={{
                  backgroundColor: C.surface2,
                  paddingHorizontal: 14,
                  paddingVertical: 6,
                  borderRadius: 20,
                  borderWidth: 1,
                  borderColor: C.accent,
                }}>
                  <Text style={{ color: C.accent, fontSize: 15, fontFamily: 'Jakarta_700Bold' }}>{budgetText}</Text>
                </View>
              )}
              {job.estimated_hours != null && (
                <Text style={{ color: C.textMuted, fontSize: 13, fontFamily: 'Inter_400Regular' }}>
                  {job.estimated_hours}h
                </Text>
              )}
            </View>
          </View>
        </View>

        {/* Details */}
        <View style={{
          marginHorizontal: 20,
          backgroundColor: C.surface,
          borderRadius: 16,
          padding: 16,
          marginBottom: 16,
          borderWidth: 1,
          borderColor: C.line,
        }}>
          <Text style={{ color: C.textPrimary, fontSize: 14, fontFamily: 'Jakarta_600SemiBold', marginBottom: 12 }}>
            {es ? 'Detalles del Trabajo' : 'Job Details'}
          </Text>
          {([
            [es ? 'Fecha' : 'Date', job.scheduled_date],
            [es ? 'Hora' : 'Time', job.scheduled_time],
            [es ? 'Duración estimada' : 'Duration', `${job.estimated_hours}h`],
            [es ? 'Código postal' : 'ZIP', job.zip || '—'],
            ...(((job as any).address) ? [[es ? 'Dirección' : 'Address', (job as any).address] as [string, string]] : []),
            ...(job.bedrooms ? [[es ? 'Habitaciones' : 'Bedrooms', String(job.bedrooms)] as [string, string]] : []),
            ...(job.bathrooms ? [[es ? 'Baños' : 'Bathrooms', String(job.bathrooms)] as [string, string]] : []),
            ...(job.square_meters ? [[es ? 'Metros cuadrados' : 'Square meters', `${job.square_meters} m²`] as [string, string]] : []),
          ] as [string, string][]).map(([label, value], idx, arr) => (
            <View key={label} style={{
              flexDirection: 'row',
              justifyContent: 'space-between',
              paddingVertical: 10,
              borderBottomWidth: idx < arr.length - 1 ? 1 : 0,
              borderBottomColor: C.line,
            }}>
              <Text style={{ color: C.textSecondary, fontSize: 13, fontFamily: 'Inter_400Regular' }}>{label}</Text>
              <Text style={{ color: C.textPrimary, fontSize: 13, fontFamily: 'Inter_400Regular' }}>{value}</Text>
            </View>
          ))}
        </View>

        {/* Open bidding: everyone can see the current offers */}
        <View style={{ marginHorizontal: 20, marginBottom: 16, backgroundColor: C.surface, borderRadius: 16, padding: 16, ...cardShadow, borderWidth: 1, borderColor: C.line }}>
          <Text style={{ color: C.textPrimary, fontSize: 14, fontFamily: 'Jakarta_600SemiBold', marginBottom: 10 }}>
            {es ? `Ofertas actuales (${bids.length})` : `Current offers (${bids.length})`}
          </Text>
          {bids.length === 0 ? (
            <Text style={{ color: C.textMuted, fontSize: 13, fontFamily: 'Inter_400Regular' }}>
              {es ? 'Todavía no hay ofertas. Sé el primero.' : 'No offers yet. Be the first.'}
            </Text>
          ) : bids.map((b, idx) => (
            <View key={b.id} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 8, borderTopWidth: idx === 0 ? 0 : 1, borderTopColor: C.line }}>
              <Feather name={b.provider_type === 'company' ? 'briefcase' : 'user'} size={14} color={b.is_mine ? C.accent : C.textMuted} style={{ marginRight: 10 }} />
              <Text style={{ flex: 1, color: b.is_mine ? C.accent : C.textSecondary, fontSize: 13, fontFamily: b.is_mine ? 'Jakarta_600SemiBold' : 'Inter_400Regular' }} numberOfLines={1}>
                {b.is_mine ? (es ? 'Tu oferta' : 'Your offer') : b.provider_name}
              </Text>
              {idx === 0 && bids.length > 1 ? (
                <Text style={{ color: C.success, fontSize: 10, fontFamily: 'Jakarta_600SemiBold', marginRight: 8 }}>{es ? 'MÁS BAJA' : 'LOWEST'}</Text>
              ) : null}
              <Text style={{ color: C.textPrimary, fontSize: 14, fontFamily: 'Jakarta_700Bold' }}>{fmtBid(b)}</Text>
            </View>
          ))}
        </View>

        {job.description ? (
          <View style={{
            marginHorizontal: 20,
            backgroundColor: C.surface,
            borderRadius: 16,
            padding: 16,
            borderWidth: 1,
            borderColor: C.line,
          }}>
            <Text style={{ color: C.textPrimary, fontSize: 14, fontFamily: 'Jakarta_600SemiBold', marginBottom: 8 }}>
              {es ? 'Descripción' : 'Description'}
            </Text>
            <Text style={{ color: C.textSecondary, fontSize: 13, fontFamily: 'Inter_400Regular', lineHeight: 20 }}>
              {job.description}
            </Text>
          </View>
        ) : null}
      </ScrollView>

      {/* Sticky apply button */}
      <View style={{
        position: 'absolute',
        bottom: 0,
        left: 0,
        right: 0,
        paddingHorizontal: 20,
        paddingBottom: 32,
        paddingTop: 16,
        backgroundColor: C.background,
        borderTopWidth: 1,
        borderTopColor: C.line,
      }}>
        {isJobClosed ? (
          <View style={{
            backgroundColor: C.surface2,
            borderRadius: 12,
            paddingVertical: 16,
            alignItems: 'center',
            borderWidth: 1,
            borderColor: C.line,
          }}>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <Feather name="lock" size={16} color={C.textMuted} style={{ marginRight: 8 }} />
              <Text style={{ color: C.textMuted, fontSize: 14, fontFamily: 'Jakarta_600SemiBold' }}>
                {es ? 'Este trabajo ya no está disponible' : 'This job is no longer available'}
              </Text>
            </View>
          </View>
        ) : isNotEligible ? (
          <View style={{
            backgroundColor: '#FFE4E6',
            borderRadius: 12,
            paddingVertical: 16,
            alignItems: 'center',
            borderWidth: 1,
            borderColor: `${C.danger}40`,
          }}>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <Feather name="slash" size={16} color={C.danger} style={{ marginRight: 8 }} />
              <Text style={{ color: C.danger, fontSize: 14, fontFamily: 'Jakarta_600SemiBold' }}>
                {es ? 'Solo empresas pueden aplicar a trabajos comerciales' : 'Only companies can apply to commercial jobs'}
              </Text>
            </View>
          </View>
        ) : applied ? (
          <View style={{
            backgroundColor: '#D1FAE5',
            borderRadius: 12,
            paddingVertical: 16,
            alignItems: 'center',
            borderWidth: 1,
            borderColor: C.success,
          }}>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <Feather name="check-circle" size={16} color={C.success} style={{ marginRight: 8 }} />
              <Text style={{ color: C.success, fontSize: 15, fontFamily: 'Jakarta_600SemiBold' }}>
                {myBid ? `${es ? 'Tu oferta' : 'Your offer'}: ${fmtBid(myBid)}` : (es ? 'Oferta enviada' : 'Offer submitted')}
              </Text>
            </View>
            {canEditMyBid ? (
              <TouchableOpacity onPress={() => openBidModal(true)} style={{ marginTop: 8 }} activeOpacity={0.7}>
                <Text style={{ color: C.accent, fontSize: 13, fontFamily: 'Jakarta_600SemiBold' }}>
                  {es ? 'Cambiar mi oferta' : 'Change my offer'}
                </Text>
              </TouchableOpacity>
            ) : null}
          </View>
        ) : (
          <TouchableOpacity
            onPress={() => openBidModal(false)}
            style={{
              backgroundColor: C.accent,
              borderRadius: 12,
              paddingVertical: 16,
              alignItems: 'center',
            }}
            activeOpacity={0.85}
          >
            <Text style={{ color: '#FFFFFF', fontSize: 16, fontFamily: 'Jakarta_600SemiBold' }}>
              {es ? 'Aplicar Ahora' : 'Apply Now'}
            </Text>
          </TouchableOpacity>
        )}
      </View>

      {/* Apply modal */}
      <Modal visible={modalVisible} transparent animationType="slide" onRequestClose={() => setModalVisible(false)}>
        <View style={{ flex: 1, backgroundColor: 'rgba(13,27,42,0.7)', justifyContent: 'flex-end' }}>
          <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
            <ScrollView keyboardShouldPersistTaps="handled" bounces={false}>
              <View style={{
                backgroundColor: C.surface,
                borderTopLeftRadius: 24,
                borderTopRightRadius: 24,
                paddingHorizontal: 24,
                paddingTop: 24,
                paddingBottom: 40,
                borderTopWidth: 1,
                borderTopColor: C.line,
              }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
                  <Text style={{ color: C.textPrimary, fontSize: 20, fontFamily: 'Jakarta_700Bold' }}>
                    {editingBid ? (es ? 'Cambiar Oferta' : 'Change Your Offer') : (es ? 'Enviar Oferta' : 'Submit Your Bid')}
                  </Text>
                  <TouchableOpacity onPress={() => setModalVisible(false)}>
                    <Feather name="x" size={22} color={C.textSecondary} />
                  </TouchableOpacity>
                </View>

                <Input
                  label={`${es ? 'Tu oferta' : 'Your bid'} (${isColombia ? 'COP' : 'USD'})`}

                  value={bidAmount}
                  onChangeText={(v) => setBidAmount(formatBidInput(v, isColombia))}
                  keyboardType="decimal-pad"
                  iconName="dollar-sign"
                />

                {budgetValue ? (
                  <TouchableOpacity
                    onPress={() => setBidAmount(formatBidInput(String(Math.round(budgetValue)), isColombia))}
                    style={{ alignSelf: 'flex-start', marginBottom: 14, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 20, backgroundColor: C.surface2, borderWidth: 1, borderColor: C.line }}
                    activeOpacity={0.8}
                  >
                    <Text style={{ color: C.textSecondary, fontSize: 12, fontFamily: 'Jakarta_600SemiBold' }}>
                      {es ? `Aceptar el presupuesto (${budgetText})` : `Accept the budget (${budgetText})`}
                    </Text>
                  </TouchableOpacity>
                ) : null}

                <Input
                  label={es ? 'Mensaje (opcional)' : 'Message (optional)'}
                  value={message}
                  onChangeText={setMessage}
                  multiline
                  numberOfLines={3}
                />

                <View style={{ flexDirection: 'row', gap: 12, marginTop: 8 }}>
                  <TouchableOpacity
                    onPress={() => setModalVisible(false)}
                    style={{
                      flex: 1,
                      backgroundColor: C.surface2,
                      borderRadius: 12,
                      paddingVertical: 14,
                      alignItems: 'center',
                      borderWidth: 1,
                      borderColor: C.line,
                    }}
                  >
                    <Text style={{ color: C.textSecondary, fontSize: 14, fontFamily: 'Jakarta_600SemiBold' }}>
                      {es ? 'Cancelar' : 'Cancel'}
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={handleApply}
                    disabled={submitting}
                    style={{
                      flex: 2,
                      backgroundColor: C.accent,
                      borderRadius: 12,
                      paddingVertical: 14,
                      alignItems: 'center',
                      opacity: submitting ? 0.6 : 1,
                    }}
                    activeOpacity={0.85}
                  >
                    {submitting ? (
                      <ActivityIndicator color="#FFFFFF" />
                    ) : (
                      <Text style={{ color: '#FFFFFF', fontSize: 14, fontFamily: 'Jakarta_600SemiBold' }}>
                        {es ? 'Enviar' : 'Submit'}
                      </Text>
                    )}
                  </TouchableOpacity>
                </View>
              </View>
            </ScrollView>
          </KeyboardAvoidingView>
        </View>
      </Modal>
    </View>
  );
}
