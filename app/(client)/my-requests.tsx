import React, { useState, useEffect, useCallback, useRef } from 'react';
import { View, Text, TouchableOpacity, FlatList, ActivityIndicator, Modal, Alert, ScrollView, Image, TextInput } from 'react-native';
import RatingModal from '@/components/ui/RatingModal';
import { SkeletonList } from '@/components/ui/Skeleton';
import { useRouter, useFocusEffect } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import EmptyState from '@/components/ui/EmptyState';
import Input from '@/components/ui/Input';
import LocationSelector from '@/components/ui/LocationSelector';
import { useAuthStore } from '@/store/authStore';
import { supabase } from '@/lib/supabase';
import { formatUSD, formatCOP } from '@/lib/countryData';
import { useLang } from '@/context/LanguageContext';
import { C } from '@/constants/theme';
import type { JobRequest } from '@/types';

type Tab = 'open' | 'in_progress' | 'completed' | 'expired';

function timeAgo(iso: string, es: boolean): string {
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
  if (days === 0) return es ? 'Hoy' : 'Today';
  if (days === 1) return es ? 'Ayer' : 'Yesterday';
  return es ? `Hace ${days}d` : `${days}d ago`;
}

function formatDateInput(raw: string): string {
  const d = raw.replace(/\D/g, '').slice(0, 8);
  if (d.length <= 2) return d;
  if (d.length <= 4) return `${d.slice(0, 2)}/${d.slice(2)}`;
  return `${d.slice(0, 2)}/${d.slice(2, 4)}/${d.slice(4)}`;
}

function formatTimeInput(raw: string): string {
  const d = raw.replace(/\D/g, '').slice(0, 4);
  if (d.length <= 2) return d;
  return `${d.slice(0, 2)}:${d.slice(2)}`;
}

function parseDateInput(value: string): string | null {
  const match = value.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!match) return null;
  const [, mm, dd, yyyy] = match;
  const d = new Date(`${yyyy}-${mm}-${dd}T12:00:00`);
  if (isNaN(d.getTime())) return null;
  return `${yyyy}-${mm}-${dd}`;
}

function parseTimeInput(value: string, ampm: 'AM' | 'PM'): string | null {
  const match = value.match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  let hours = parseInt(match[1], 10);
  const minutes = parseInt(match[2], 10);
  if (hours < 1 || hours > 12 || minutes < 0 || minutes > 59) return null;
  if (ampm === 'AM') {
    if (hours === 12) hours = 0;
  } else {
    if (hours !== 12) hours += 12;
  }
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:00`;
}

function isoDateToDisplay(iso: string): string {
  const [yyyy, mm, dd] = iso.split('-');
  return `${mm}/${dd}/${yyyy}`;
}

function isoTimeToDisplay(t: string): { time: string; ampm: 'AM' | 'PM' } {
  const parts = t.split(':');
  const h = parseInt(parts[0], 10);
  const period: 'AM' | 'PM' = h < 12 ? 'AM' : 'PM';
  const h12 = h === 0 ? 12 : h > 12 ? h - 12 : h;
  return { time: `${String(h12).padStart(2, '0')}:${parts[1]}`, ampm: period };
}

// ─── Edit Modal ────────────────────────────────────────────────────────────────

interface EditModalProps {
  job: JobRequest | null;
  visible: boolean;
  es: boolean;
  isColombia: boolean;
  onClose: () => void;
  onSaved: () => void;
}

function EditModal({ job, visible, es, isColombia, onClose, onSaved }: EditModalProps) {
  const [scheduledDate, setScheduledDate] = useState('');
  const [scheduledTime, setScheduledTime] = useState('');
  const [ampm, setAmpm] = useState<'AM' | 'PM'>('AM');
  const [dateError, setDateError] = useState('');
  const [timeError, setTimeError] = useState('');
  const [estimatedHours, setEstimatedHours] = useState('');
  const [budget, setBudget] = useState('');
  const [description, setDescription] = useState('');
  const [editState, setEditState] = useState('');
  const [editCity, setEditCity] = useState('');
  const [saving, setSaving] = useState(false);
  const [editBedrooms, setEditBedrooms] = useState('');
  const [editBathrooms, setEditBathrooms] = useState('');
  const [editSquareMeters, setEditSquareMeters] = useState('');

  useEffect(() => {
    if (!job || !visible) return;
    setEstimatedHours(String(job.estimated_hours ?? ''));
    setBudget(String(job.budget_usd ?? job.budget_cop ?? ''));
    setDescription(job.description ?? '');
    setEditState(job.state ?? '');
    setEditCity(job.city ?? '');
    setEditBedrooms(job.bedrooms ? String(job.bedrooms) : '');
    setEditBathrooms(job.bathrooms ? String(job.bathrooms) : '');
    setEditSquareMeters(job.square_meters ? String(job.square_meters) : '');
    setScheduledDate(job.scheduled_date ? isoDateToDisplay(job.scheduled_date) : '');
    if (job.scheduled_time) {
      const parsed = isoTimeToDisplay(job.scheduled_time);
      setScheduledTime(parsed.time);
      setAmpm(parsed.ampm);
    } else {
      setScheduledTime('');
      setAmpm('AM');
    }
    setDateError('');
    setTimeError('');
  }, [job?.id, visible]);

  const handleSave = async () => {
    if (!job) return;
    if (!estimatedHours || !budget) {
      Alert.alert(
        es ? 'Campos requeridos' : 'Required fields',
        es ? 'Por favor completa todos los campos.' : 'Please fill in all fields.',
      );
      return;
    }

    const isoDate = parseDateInput(scheduledDate);
    const isoTime = parseTimeInput(scheduledTime, ampm);

    let hasError = false;
    if (!isoDate) {
      setDateError(es ? 'Formato inválido. Usa MM/DD/AAAA' : 'Invalid format. Use MM/DD/YYYY');
      hasError = true;
    } else {
      setDateError('');
    }
    if (!isoTime) {
      setTimeError(es ? 'Formato inválido. Usa HH:MM' : 'Invalid format. Use HH:MM');
      hasError = true;
    } else {
      setTimeError('');
    }
    if (hasError) return;

    const hoursNum = parseFloat(estimatedHours);
    if (isNaN(hoursNum) || hoursNum <= 0) {
      Alert.alert(
        es ? 'Horas inválidas' : 'Invalid hours',
        es ? 'Ingresa un número válido de horas mayor a 0.' : 'Please enter a valid number of hours greater than 0.',
      );
      return;
    }
    const budgetNum = parseFloat(budget.replace(/[^0-9.]/g, ''));
    if (isNaN(budgetNum) || budgetNum <= 0) {
      Alert.alert(
        es ? 'Presupuesto inválido' : 'Invalid budget',
        es ? 'Ingresa un presupuesto válido mayor a 0.' : 'Please enter a valid budget greater than 0.',
      );
      return;
    }

    setSaving(true);
    try {
      const updateData: Record<string, unknown> = {
        scheduled_date: isoDate!,
        scheduled_time: isoTime!,
        estimated_hours: hoursNum,
        description: description || null,
        state: editState || null,
        city: editCity || null,
      };
      if (isColombia) {
        updateData.budget_cop = budgetNum;
        updateData.budget_usd = null;
      } else {
        updateData.budget_usd = budgetNum;
        updateData.budget_cop = null;
      }
      // Property details (residential only) — null clears the value
      if (job.service_type === 'residential') {
        const bedsNum = parseInt(editBedrooms, 10);
        const bathsNum = parseFloat(editBathrooms);
        updateData.bedrooms = (!isNaN(bedsNum) && bedsNum > 0) ? bedsNum : null;
        updateData.bathrooms = (!isNaN(bathsNum) && bathsNum > 0) ? bathsNum : null;
      }
      const sqm = parseFloat(editSquareMeters.replace(/[^0-9.]/g, ''));
      updateData.square_meters = (!isNaN(sqm) && sqm > 0) ? sqm : null;

      const { error } = await supabase.from('job_requests').update(updateData).eq('id', job.id);
      if (error) throw error;
      onSaved();
      onClose();
    } catch (e: any) {
      Alert.alert('Error', e.message ?? 'Failed to save.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: 'rgba(13,27,42,0.7)', justifyContent: 'flex-end' }}>
        <View style={{
          backgroundColor: C.surface,
          borderTopLeftRadius: 24,
          borderTopRightRadius: 24,
          paddingTop: 20,
          paddingBottom: 40,
          maxHeight: '90%',
          borderTopWidth: 1,
          borderTopColor: C.line,
        }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 24, marginBottom: 20 }}>
            <Text style={{ color: C.textPrimary, fontSize: 20, fontFamily: 'Jakarta_700Bold' }}>
              {es ? 'Editar Solicitud' : 'Edit Request'}
            </Text>
            <TouchableOpacity onPress={onClose} style={{ width: 36, height: 36, backgroundColor: C.surface2, borderRadius: 18, alignItems: 'center', justifyContent: 'center' }}>
              <Feather name="x" size={18} color={C.textSecondary} />
            </TouchableOpacity>
          </View>

          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 24, paddingBottom: 8 }} keyboardShouldPersistTaps="handled">
            <Input
              label={es ? 'Fecha (MM/DD/AAAA)' : 'Date (MM/DD/YYYY)'}

              value={scheduledDate}
              onChangeText={(v) => { setScheduledDate(formatDateInput(v)); setDateError(''); }}
              keyboardType="numeric"
              maxLength={10}
              iconName="calendar"
              error={dateError || undefined}
            />
            <Input
              label={es ? 'Hora' : 'Time'}

              value={scheduledTime}
              onChangeText={(v) => { setScheduledTime(formatTimeInput(v)); setTimeError(''); }}
              keyboardType="numeric"
              maxLength={5}
              iconName="clock"
              error={timeError || undefined}
              rightElement={
                <View style={{ flexDirection: 'row', borderRadius: 8, overflow: 'hidden', borderWidth: 1, borderColor: C.line }}>
                  {(['AM', 'PM'] as const).map((period) => (
                    <TouchableOpacity
                      key={period}
                      onPress={() => setAmpm(period)}
                      style={{ paddingHorizontal: 10, paddingVertical: 6, backgroundColor: ampm === period ? C.accent : 'transparent' }}
                    >
                      <Text style={{ color: ampm === period ? '#000' : C.textSecondary, fontSize: 13, fontFamily: 'Jakarta_600SemiBold' }}>
                        {period}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              }
            />
            <Input
              label={es ? 'Horas Estimadas' : 'Estimated Hours'}
              value={estimatedHours}
              onChangeText={setEstimatedHours}
              keyboardType="decimal-pad"
              iconName="clock"
            />
            <Input
              label={isColombia ? `${es ? 'Presupuesto' : 'Budget'} (COP)` : `${es ? 'Presupuesto' : 'Budget'} (USD)`}
              value={budget}
              onChangeText={setBudget}
              keyboardType="decimal-pad"
              iconName="dollar-sign"
            />
            <Input
              label={es ? 'Descripción' : 'Description'}
              value={description}
              onChangeText={setDescription}
              multiline
              numberOfLines={3}
            />
            <LocationSelector
              country={isColombia ? 'colombia' : 'usa'}
              state={editState}
              city={editCity}
              onStateChange={(s) => { setEditState(s); setEditCity(''); }}
              onCityChange={(c) => setEditCity(c)}
              es={es}
            />

            {/* Property details */}
            {job?.service_type === 'residential' && (
              <>
                <Text style={{ color: C.textSecondary, fontSize: 11, fontFamily: 'Jakarta_600SemiBold', textTransform: 'uppercase', letterSpacing: 1, marginTop: 12, marginBottom: 8 }}>
                  {es ? 'Detalles (opcional)' : 'Details (optional)'}
                </Text>
                <Text style={{ color: C.textSecondary, fontSize: 12, fontFamily: 'Inter_500Medium', marginBottom: 6 }}>
                  {es ? 'Habitaciones' : 'Bedrooms'}
                </Text>
                <View style={{ flexDirection: 'row', gap: 8, marginBottom: 12 }}>
                  {['1', '2', '3', '4', '5', '6+'].map((n) => {
                    const active = editBedrooms === n;
                    return (
                      <TouchableOpacity key={n} onPress={() => setEditBedrooms(active ? '' : n)}
                        style={{ flex: 1, paddingVertical: 8, borderRadius: 10, borderWidth: 1.5, borderColor: active ? C.accent : C.line, backgroundColor: active ? '#E8F0FB' : C.surface, alignItems: 'center' }}>
                        <Text style={{ fontSize: 13, fontFamily: active ? 'Jakarta_700Bold' : 'Inter_400Regular', color: active ? C.accent : C.textSecondary }}>{n}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
                <Text style={{ color: C.textSecondary, fontSize: 12, fontFamily: 'Inter_500Medium', marginBottom: 6 }}>
                  {es ? 'Baños' : 'Bathrooms'}
                </Text>
                <View style={{ flexDirection: 'row', gap: 8, marginBottom: 12 }}>
                  {['1', '1.5', '2', '2.5', '3', '3+'].map((n) => {
                    const active = editBathrooms === n;
                    return (
                      <TouchableOpacity key={n} onPress={() => setEditBathrooms(active ? '' : n)}
                        style={{ flex: 1, paddingVertical: 8, borderRadius: 10, borderWidth: 1.5, borderColor: active ? C.accent : C.line, backgroundColor: active ? '#E8F0FB' : C.surface, alignItems: 'center' }}>
                        <Text style={{ fontSize: 13, fontFamily: active ? 'Jakarta_700Bold' : 'Inter_400Regular', color: active ? C.accent : C.textSecondary }}>{n}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </>
            )}
            <Input
              label={es ? 'Metros cuadrados m² (opcional)' : 'Square meters m² (optional)'}

              value={editSquareMeters}
              onChangeText={setEditSquareMeters}
              keyboardType="decimal-pad"
              iconName="maximize"
            />

            <View style={{ flexDirection: 'row', gap: 12, marginTop: 8 }}>
              <TouchableOpacity
                onPress={onClose}
                style={{ flex: 1, height: 52, borderRadius: 12, borderWidth: 1, borderColor: C.line, alignItems: 'center', justifyContent: 'center' }}
              >
                <Text style={{ color: C.textSecondary, fontSize: 15, fontFamily: 'Inter_500Medium' }}>
                  {es ? 'Cancelar' : 'Cancel'}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={handleSave}
                disabled={saving}
                style={{ flex: 2, height: 52, borderRadius: 12, backgroundColor: C.accent, alignItems: 'center', justifyContent: 'center', opacity: saving ? 0.6 : 1 }}
                activeOpacity={0.85}
              >
                {saving ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text style={{ color: '#FFFFFF', fontSize: 15, fontFamily: 'Jakarta_600SemiBold' }}>
                    {es ? 'Guardar Cambios' : 'Save Changes'}
                  </Text>
                )}
              </TouchableOpacity>
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

// ─── Request Card ──────────────────────────────────────────────────────────────

const RequestCard = React.memo(function RequestCard({
  req,
  isColombia,
  es,
  onViewBids,
  onEdit,
  onCancel,
  onRate,
  onDispute,
  onSignWO,
  onCancelRecurrence,
}: {
  req: JobRequest;
  isColombia: boolean;
  es: boolean;
  onViewBids: () => void;
  onEdit: () => void;
  onCancel: () => void;
  onRate?: () => void;
  onDispute?: () => void;
  onSignWO?: () => void;
  onCancelRecurrence?: () => void;
}) {
  const freq = req.frequency ?? 'one_time';
  const recurring = freq !== 'one_time' && !!freq && req.status !== 'cancelled' && !(req as any).recurrence_cancelled;
  const freqLabel = freq.startsWith('custom:')
    ? (es ? 'Días personalizados' : 'Custom days')
    : ({ weekly: es ? 'Semanal' : 'Weekly', biweekly: es ? 'Quincenal' : 'Bi-weekly', monthly: es ? 'Mensual' : 'Monthly' } as Record<string, string>)[freq] ?? freq;
  const isCommercial = req.service_type === 'commercial';
  const accentColor = isCommercial ? C.accent2 : C.accent;
  const budgetText = req.budget_usd
    ? formatUSD(req.budget_usd)
    : req.budget_cop ? formatCOP(req.budget_cop) : null;
  const location = isColombia ? req.city : `${req.city}, ${req.state}`;

  const serviceLabel = isCommercial
    ? (es ? 'Limpieza Comercial' : 'Commercial Cleaning')
    : (es ? 'Limpieza Residencial' : 'Residential Cleaning');
  const serviceTag = isCommercial
    ? (es ? 'COMERCIAL' : 'COMMERCIAL')
    : (es ? 'RESIDENCIAL' : 'RESIDENTIAL');

  return (
    <View style={{
      backgroundColor: C.surface,
      borderRadius: 16,
      marginBottom: 12,
      overflow: 'hidden',
      borderLeftWidth: 3,
      borderLeftColor: accentColor,
      borderWidth: 1,
      borderColor: C.line,
    }}>
      <View style={{ padding: 16 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 8 }}>
          <Text style={{ color: C.textPrimary, fontSize: 15, fontFamily: 'Jakarta_600SemiBold', flex: 1, marginRight: 8 }} numberOfLines={1}>
            {serviceLabel}
          </Text>
          <View style={{
            backgroundColor: '#E8F0FB',
            paddingHorizontal: 8,
            paddingVertical: 3,
            borderRadius: 8,
            borderWidth: 1,
            borderColor: accentColor,
          }}>
            <Text style={{ color: accentColor, fontSize: 11, fontFamily: 'Jakarta_600SemiBold' }}>{serviceTag}</Text>
          </View>
        </View>

        <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 10 }}>
          <Feather name="map-pin" size={11} color={C.textMuted} style={{ marginRight: 4 }} />
          <Text style={{ color: C.textSecondary, fontSize: 12, fontFamily: 'Inter_400Regular', marginRight: 12 }}>
            {location}
          </Text>
          <Feather name="calendar" size={11} color={C.textMuted} style={{ marginRight: 4 }} />
          <Text style={{ color: C.textSecondary, fontSize: 12, fontFamily: 'Inter_400Regular' }}>
            {req.scheduled_date ? isoDateToDisplay(req.scheduled_date) : '—'}
          </Text>
        </View>

        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          {budgetText && (
            <View style={{ backgroundColor: C.surface2, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 20, borderWidth: 1, borderColor: C.accent }}>
              <Text style={{ color: C.accent, fontSize: 13, fontFamily: 'Jakarta_600SemiBold' }}>{budgetText}</Text>
            </View>
          )}
          <Text style={{ color: C.textMuted, fontSize: 12, fontFamily: 'Inter_400Regular', marginLeft: 'auto' }}>
            {timeAgo(req.created_at, es)}
          </Text>
        </View>

        {/* Completion photo — shown when provider has finished the job */}
        {req.status === 'completed' && (req as any).completion_photo_url ? (
          <View style={{ marginTop: 12 }}>
            <Text style={{ color: C.textMuted, fontSize: 11, fontFamily: 'Inter_500Medium', marginBottom: 6 }}>
              {es ? 'Foto del trabajo terminado' : 'Completed work photo'}
            </Text>
            <Image
              source={{ uri: (req as any).completion_photo_url }}
              style={{ width: '100%', height: 140, borderRadius: 10, backgroundColor: C.surface2 }}
              resizeMode="cover"
            />
          </View>
        ) : null}
      </View>

      {/* WO signature banner */}
      {onSignWO && (
        <TouchableOpacity
          onPress={onSignWO}
          style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: '#FEF3C7', padding: 10, paddingHorizontal: 14, borderTopWidth: 1, borderTopColor: '#F59E0B40' }}
          activeOpacity={0.8}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Feather name="alert-triangle" size={13} color="#D97706" />
            <Text style={{ color: '#92400E', fontSize: 12, fontFamily: 'Jakarta_600SemiBold' }}>
              {es ? 'Firma requerida' : 'Signature Required'}
            </Text>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
            <Text style={{ color: '#D97706', fontSize: 12, fontFamily: 'Jakarta_600SemiBold' }}>
              {es ? 'Firmar' : 'Sign Now'}
            </Text>
            <Feather name="chevron-right" size={13} color="#D97706" />
          </View>
        </TouchableOpacity>
      )}

      {/* Footer */}
      <View style={{ borderTopWidth: 1, borderTopColor: C.line }}>
        {req.status === 'open' ? (
          <>
            {/* View bids row */}
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 10 }}>
              <TouchableOpacity onPress={onViewBids} style={{ flexDirection: 'row', alignItems: 'center' }}>
                <Feather name="tag" size={13} color={C.accent} style={{ marginRight: 4 }} />
                <Text style={{ color: C.accent, fontSize: 13, fontFamily: 'Jakarta_600SemiBold' }}>
                  {es ? 'Ver Ofertas' : 'View Bids'}
                </Text>
              </TouchableOpacity>
              <Text style={{ color: C.textMuted, fontSize: 12, fontFamily: 'Inter_400Regular' }}>
                {req.estimated_hours ?? '—'}h
              </Text>
            </View>
            {/* Edit / Cancel row */}
            <View style={{ flexDirection: 'row', borderTopWidth: 1, borderTopColor: C.line }}>
              <TouchableOpacity
                onPress={onEdit}
                style={{ flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingVertical: 10, gap: 4 }}
                activeOpacity={0.75}
              >
                <Feather name="edit-2" size={13} color={C.textSecondary} />
                <Text style={{ color: C.textSecondary, fontSize: 13, fontFamily: 'Inter_500Medium' }}>
                  {es ? 'Editar' : 'Edit'}
                </Text>
              </TouchableOpacity>
              <View style={{ width: 1, backgroundColor: C.line }} />
              <TouchableOpacity
                onPress={onCancel}
                style={{ flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingVertical: 10, gap: 4 }}
                activeOpacity={0.75}
              >
                <Feather name="x-circle" size={13} color={C.danger} />
                <Text style={{ color: C.danger, fontSize: 13, fontFamily: 'Inter_500Medium' }}>
                  {es ? 'Cancelar' : 'Cancel'}
                </Text>
              </TouchableOpacity>
            </View>
          </>
        ) : req.status === 'accepted' ? (
          /* Provider selected — WO signature banner + View Bids link */
          <>
            {onSignWO && (
              <TouchableOpacity
                onPress={onSignWO}
                activeOpacity={0.85}
                style={{
                  flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
                  paddingHorizontal: 16, paddingVertical: 10,
                  backgroundColor: '#FFF7ED',
                  borderTopWidth: 1, borderTopColor: '#FED7AA',
                }}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Feather name="alert-triangle" size={14} color="#F97316" />
                  <Text style={{ color: '#C2410C', fontSize: 13, fontFamily: 'Jakarta_700Bold' }}>
                    {es ? 'Firma requerida' : 'Signature required'}
                  </Text>
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                  <Text style={{ color: '#F97316', fontSize: 12, fontFamily: 'Jakarta_600SemiBold' }}>
                    {es ? 'Firmar WO' : 'Sign WO'}
                  </Text>
                  <Feather name="chevron-right" size={13} color="#F97316" />
                </View>
              </TouchableOpacity>
            )}
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 10 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <Feather name="user-check" size={13} color={C.success} style={{ marginRight: 4 }} />
                <Text style={{ color: C.success, fontSize: 13, fontFamily: 'Jakarta_600SemiBold' }}>
                  {es ? 'Proveedor Asignado' : 'Provider Assigned'}
                </Text>
              </View>
              <TouchableOpacity onPress={onViewBids} style={{ flexDirection: 'row', alignItems: 'center' }}>
                <Feather name="tag" size={13} color={C.accent} style={{ marginRight: 4 }} />
                <Text style={{ color: C.accent, fontSize: 13, fontFamily: 'Jakarta_600SemiBold' }}>
                  {es ? 'Ver' : 'View'}
                </Text>
              </TouchableOpacity>
            </View>
          </>
        ) : (
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 10 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <Feather
                name={req.status === 'in_progress' ? 'zap' : 'check-circle'}
                size={13}
                color={req.status === 'in_progress' ? '#3B82F6' : req.status === 'cancelled' ? C.danger : C.success}
                style={{ marginRight: 4 }}
              />
              <Text style={{ color: req.status === 'in_progress' ? '#3B82F6' : req.status === 'cancelled' ? C.danger : C.success, fontSize: 13, fontFamily: 'Jakarta_600SemiBold' }}>
                {req.status === 'in_progress'
                  ? (es ? 'En Progreso' : 'In Progress')
                  : req.status === 'cancelled'
                  ? (es ? 'Cancelada' : 'Cancelled')
                  : (es ? 'Completada' : 'Completed')}
              </Text>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              {req.status === 'completed' && onRate && (
                <TouchableOpacity onPress={onRate} style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
                  <Feather name="star" size={13} color="#F59E0B" />
                  <Text style={{ color: '#F59E0B', fontSize: 12, fontFamily: 'Jakarta_600SemiBold' }}>
                    {es ? 'Calificar' : 'Rate'}
                  </Text>
                </TouchableOpacity>
              )}
              {(req.status === 'in_progress' || req.status === 'completed') && onDispute && (
                <TouchableOpacity onPress={onDispute} style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
                  <Feather name="alert-triangle" size={13} color={C.danger} />
                  <Text style={{ color: C.danger, fontSize: 12, fontFamily: 'Inter_500Medium' }}>
                    {es ? 'Disputar' : 'Dispute'}
                  </Text>
                </TouchableOpacity>
              )}
              <Text style={{ color: C.textMuted, fontSize: 12, fontFamily: 'Inter_400Regular' }}>
                {req.estimated_hours ?? '—'}h
              </Text>
            </View>
          </View>
        )}
        {recurring && (
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 10, borderTopWidth: 1, borderTopColor: C.line }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1 }}>
              <Feather name="repeat" size={13} color={C.accent} style={{ marginRight: 6 }} />
              <Text style={{ color: C.textSecondary, fontSize: 12, fontFamily: 'Inter_500Medium' }}>
                {es ? 'Servicio recurrente' : 'Recurring service'} · {freqLabel}
              </Text>
            </View>
            {onCancelRecurrence && (
              <TouchableOpacity onPress={onCancelRecurrence}>
                <Text style={{ color: C.danger, fontSize: 12, fontFamily: 'Jakarta_600SemiBold' }}>
                  {es ? 'Cancelar recurrencia' : 'Cancel recurrence'}
                </Text>
              </TouchableOpacity>
            )}
          </View>
        )}
      </View>
    </View>
  );
});

// ─── Main Screen ───────────────────────────────────────────────────────────────

export default function MyRequests() {
  const [activeTab, setActiveTab] = useState<Tab>('open');
  const router = useRouter();
  const { user } = useAuthStore();
  const { t, lang } = useLang();
  const es = lang === 'es';
  const isColombia = user?.country === 'colombia';

  const TAB_LABELS: Record<Tab, string> = {
    open: es ? 'Abiertas' : 'Open',
    in_progress: es ? 'Activas' : 'Active',
    completed: es ? 'Historial' : 'History',
    expired: es ? 'Expiradas' : 'Expired',
  };

  const [jobs, setJobs] = useState<{ open: JobRequest[]; in_progress: JobRequest[]; completed: JobRequest[]; expired: JobRequest[] }>({
    open: [], in_progress: [], completed: [], expired: [],
  });
  const [loading, setLoading] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [editJob, setEditJob] = useState<JobRequest | null>(null);
  const [ratingJob, setRatingJob] = useState<{ jobId: string; providerId: string } | null>(null);
  const [disputeJob, setDisputeJob] = useState<JobRequest | null>(null);
  const [woMap, setWoMap] = useState<Record<string, string>>({}); // jobId → woId
  const dismissedRatingRef = useRef<Set<string>>(new Set());

  const loadJobs = useCallback(async () => {
    if (!user?.id) return;
    setLoading(true);
    setFetchError(null);
    try {
      const { data, error } = await supabase
        .from('job_requests')
        .select('*')
        .eq('client_id', user.id)
        .order('created_at', { ascending: false });
      if (error) throw error;
      const allJobs = (data ?? []) as JobRequest[];
      setJobs({
        open:        allJobs.filter((j) => j.status === 'open'),
        in_progress: allJobs.filter((j) => j.status === 'accepted' || j.status === 'in_progress'),
        completed:   allJobs.filter((j) => j.status === 'completed' || j.status === 'cancelled'),
        expired:     allJobs.filter((j) => j.status === 'expired'),
      });

      // Fetch WOs pending client signature (accepted or in-progress jobs)
      const pendingJobIds = allJobs
        .filter((j) => j.status === 'accepted' || j.status === 'in_progress')
        .map((j) => j.id);
      if (pendingJobIds.length > 0) {
        const { data: wos } = await supabase
          .from('work_orders')
          .select('id, job_request_id, client_signature')
          .in('job_request_id', pendingJobIds)
          .eq('status', 'pending_signatures');
        const map: Record<string, string> = {};
        (wos ?? []).forEach((w: any) => {
          if (!w.client_signature) map[w.job_request_id] = w.id;
        });
        setWoMap(map);
      } else {
        setWoMap({});
      }

      // Auto-trigger mandatory rating for first unrated completed job
      const completedJobs = allJobs.filter((j) => j.status === 'completed');
      if (completedJobs.length > 0) {
        const completedIds = completedJobs.map((j) => j.id);
        const { data: ratedData } = await supabase
          .from('reviews')
          .select('job_id')
          .in('job_id', completedIds)
          .eq('client_id', user.id);
        const ratedIds = new Set((ratedData ?? []).map((r: any) => r.job_id as string));
        const unratedJob = completedJobs.find(
          (j) => !ratedIds.has(j.id) && !dismissedRatingRef.current.has(j.id),
        );
        if (unratedJob) {
          const { data: app } = await supabase
            .from('job_applications')
            .select('provider_id')
            .eq('job_request_id', unratedJob.id)
            .eq('status', 'accepted')
            .maybeSingle();
          if (app?.provider_id) {
            setRatingJob({ jobId: unratedJob.id, providerId: app.provider_id });
          }
        }
      }
    } catch (e: any) {
      setFetchError(e.message ?? (es ? 'Error al cargar solicitudes.' : 'Failed to load requests.'));
    } finally {
      setLoading(false);
    }
  }, [user?.id, es]);

  // Reload list every time this screen comes into focus (e.g. after returning from job-offers)
  useFocusEffect(useCallback(() => { loadJobs(); }, [loadJobs]));

  const handleCancel = (job: JobRequest) => {
    Alert.alert(
      es ? '¿Cancelar solicitud?' : 'Cancel this request?',
      es
        ? '¿Estás seguro? Los proveedores que aplicaron no podrán ver esta solicitud.'
        : 'Are you sure? Providers who applied will no longer see this request.',
      [
        { text: es ? 'No' : 'No', style: 'cancel' },
        {
          text: es ? 'Sí, cancelar' : 'Yes, cancel',
          style: 'destructive',
          onPress: async () => {
            const { error } = await supabase
              .from('job_requests')
              .update({ status: 'cancelled' })
              .eq('id', job.id);
            if (error) {
              Alert.alert('Error', error.message);
            } else {
              loadJobs();
            }
          },
        },
      ],
    );
  };

  const handleCancelRecurrence = (job: JobRequest) => {
    Alert.alert(
      es ? '¿Cancelar la recurrencia?' : 'Cancel the recurrence?',
      es
        ? 'Se cancelará el próximo servicio programado y no se crearán más. El servicio en curso no se afecta. Podrás publicar un trabajo nuevo con otro proveedor cuando quieras.'
        : 'The next scheduled service will be cancelled and no more will be created. A service in progress is not affected. You can post a new job with another provider anytime.',
      [
        { text: es ? 'No' : 'No', style: 'cancel' },
        {
          text: es ? 'Sí, cancelar' : 'Yes, cancel',
          style: 'destructive',
          onPress: async () => {
            const { error } = await supabase.rpc('cancel_recurring_series', { p_job: job.id });
            if (error) Alert.alert('Error', error.message);
            else loadJobs();
          },
        },
      ],
    );
  };

  const current = jobs[activeTab];

  const renderItem = useCallback(({ item }: { item: JobRequest }) => (
    <RequestCard
      req={item}
      isColombia={isColombia}
      es={es}
      onViewBids={() => router.push({ pathname: '/(client)/job-offers', params: { jobId: item.id } } as any)}
      onEdit={() => setEditJob(item)}
      onCancel={() => handleCancel(item)}
      onCancelRecurrence={() => handleCancelRecurrence(item)}
      onRate={item.status === 'completed' ? async () => {
        const { data: app } = await supabase
          .from('job_applications')
          .select('provider_id')
          .eq('job_request_id', item.id)
          .eq('status', 'accepted')
          .maybeSingle();
        if (app?.provider_id) {
          setRatingJob({ jobId: item.id, providerId: app.provider_id });
        }
      } : undefined}
      onDispute={(item.status === 'in_progress' || item.status === 'completed') ? () => setDisputeJob(item) : undefined}
      onSignWO={woMap[item.id] ? () => router.push({ pathname: '/(shared)/work-order', params: { woId: woMap[item.id] } } as any) : undefined}
    />
  ), [isColombia, es, router, handleCancel, woMap]);

  return (
    <View style={{ flex: 1, backgroundColor: C.background }}>
      <View style={{ paddingHorizontal: 20, paddingTop: 32, paddingBottom: 20 }}>
        <Text style={{ color: C.textPrimary, fontSize: 28, fontFamily: 'Jakarta_700Bold' }}>
          {t('client.myRequests')}
        </Text>
        <Text style={{ color: C.textSecondary, fontSize: 14, fontFamily: 'Inter_400Regular', marginTop: 4 }}>
          {t('client.requestsSubtitle')}
        </Text>
      </View>

      {/* Tab bar */}
      <View style={{
        flexDirection: 'row',
        marginHorizontal: 20,
        marginBottom: 16,
        backgroundColor: C.surface,
        borderRadius: 12,
        padding: 4,
        borderWidth: 1,
        borderColor: C.line,
      }}>
        {(Object.keys(TAB_LABELS) as Tab[]).map((tab) => {
          const isActive = activeTab === tab;
          const count = jobs[tab].length;
          return (
            <TouchableOpacity
              key={tab}
              onPress={() => setActiveTab(tab)}
              style={{
                flex: 1,
                paddingVertical: 8,
                alignItems: 'center',
                borderRadius: 8,
                backgroundColor: isActive ? C.accent : 'transparent',
                flexDirection: 'row',
                justifyContent: 'center',
              }}
              activeOpacity={0.75}
            >
              <Text style={{
                fontSize: 12,
                fontFamily: isActive ? 'Jakarta_600SemiBold' : 'Inter_400Regular',
                color: isActive ? '#FFFFFF' : C.textSecondary,
              }}>
                {TAB_LABELS[tab]}
              </Text>
              {count > 0 && (
                <View style={{
                  marginLeft: 5,
                  width: 16,
                  height: 16,
                  borderRadius: 8,
                  backgroundColor: isActive ? 'rgba(255,255,255,0.25)' : C.surface2,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}>
                  <Text style={{ fontSize: 9, color: isActive ? '#FFFFFF' : C.textSecondary, fontFamily: 'Jakarta_600SemiBold' }}>{count}</Text>
                </View>
              )}
            </TouchableOpacity>
          );
        })}
      </View>

      {loading ? (
        <View style={{ paddingHorizontal: 20, paddingTop: 4 }}>
          <SkeletonList count={4} />
        </View>
      ) : fetchError ? (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32 }}>
          <Feather name="alert-circle" size={36} color={C.danger} />
          <Text style={{ color: C.textSecondary, fontSize: 14, fontFamily: 'Inter_400Regular', marginTop: 12, textAlign: 'center' }}>
            {fetchError}
          </Text>
          <TouchableOpacity
            onPress={() => loadJobs()}
            style={{ marginTop: 16, backgroundColor: C.surface, borderWidth: 1, borderColor: C.accent, borderRadius: 10, paddingHorizontal: 20, paddingVertical: 10 }}
            activeOpacity={0.8}
          >
            <Text style={{ color: C.accent, fontSize: 14, fontFamily: 'Jakarta_600SemiBold' }}>
              {es ? 'Reintentar' : 'Retry'}
            </Text>
          </TouchableOpacity>
        </View>
      ) : current.length === 0 ? (
        <EmptyState
          title={es ? `Sin solicitudes ${TAB_LABELS[activeTab].toLowerCase()}` : `No ${TAB_LABELS[activeTab].toLowerCase()} requests`}
          subtitle={activeTab === 'expired' ? (es ? 'Las solicitudes expiradas aparecerán aquí' : 'Expired requests will appear here') : (es ? 'Publica un trabajo para comenzar' : 'Post a job to get started')}
          iconName={activeTab === 'expired' ? 'clock' : 'clipboard'}
          ctaLabel={activeTab !== 'expired' ? (es ? 'Publicar Trabajo' : 'Post a Job') : undefined}
          onCta={activeTab !== 'expired' ? () => router.push('/(client)/post-job' as any) : undefined}
        />
      ) : (
        <FlatList
          data={current}
          keyExtractor={(item) => item.id}
          renderItem={renderItem}
          contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 32 }}
          showsVerticalScrollIndicator={false}
        />
      )}

      <EditModal
        job={editJob}
        visible={!!editJob}
        es={es}
        isColombia={isColombia}
        onClose={() => setEditJob(null)}
        onSaved={() => loadJobs()}
      />

      {ratingJob && user?.id && (
        <RatingModal
          visible={!!ratingJob}
          jobId={ratingJob.jobId}
          clientId={user.id}
          providerId={ratingJob.providerId}
          es={es}
          mandatory
          onClose={() => {
            if (ratingJob) dismissedRatingRef.current.add(ratingJob.jobId);
            setRatingJob(null);
          }}
          onSubmitted={() => {
            setRatingJob(null);
            loadJobs();
          }}
        />
      )}

      <ClientDisputeModal
        job={disputeJob}
        visible={!!disputeJob}
        es={es}
        userId={user?.id ?? ''}
        onClose={() => setDisputeJob(null)}
        onSubmitted={() => {
          Alert.alert(
            es ? 'Disputa enviada' : 'Dispute submitted',
            es ? 'Tu disputa fue enviada al equipo de soporte.' : 'Your dispute has been sent to our support team.',
          );
        }}
      />
    </View>
  );
}

function ClientDisputeModal({ job, visible, es, userId, onClose, onSubmitted }: {
  job: JobRequest | null;
  visible: boolean;
  es: boolean;
  userId: string;
  onClose: () => void;
  onSubmitted: () => void;
}) {
  const [reason, setReason] = useState('');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => { if (!visible) { setReason(''); setDescription(''); } }, [visible]);

  const handleSubmit = async () => {
    if (!job) return;
    if (!reason.trim()) {
      Alert.alert(es ? 'Requerido' : 'Required', es ? 'Escribe la razón de la disputa.' : 'Please enter a reason for the dispute.');
      return;
    }
    setSaving(true);
    try {
      const { error } = await supabase.from('disputes').insert({
        job_request_id: job.id,
        opened_by: userId,
        reason: reason.trim(),
        description: description.trim() || null,
        status: 'open',
      });
      if (error) throw error;
      onSubmitted();
      onClose();
    } catch (e: any) {
      Alert.alert('Error', e.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: 'rgba(13,27,42,0.55)', justifyContent: 'flex-end' }}>
        <View style={{ backgroundColor: C.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 24, paddingBottom: 40, borderTopWidth: 1, borderTopColor: C.line }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
            <Text style={{ color: C.textPrimary, fontSize: 20, fontFamily: 'Jakarta_700Bold' }}>
              {es ? 'Abrir Disputa' : 'Open Dispute'}
            </Text>
            <TouchableOpacity onPress={onClose} style={{ width: 36, height: 36, backgroundColor: C.surface2, borderRadius: 18, alignItems: 'center', justifyContent: 'center' }}>
              <Feather name="x" size={18} color={C.textSecondary} />
            </TouchableOpacity>
          </View>
          <Text style={{ color: C.textSecondary, fontSize: 14, fontFamily: 'Inter_400Regular', marginBottom: 16, lineHeight: 20 }}>
            {es
              ? 'Describe el problema con este trabajo. El equipo de soporte revisará tu disputa.'
              : 'Describe the issue with this job. Our support team will review your dispute.'}
          </Text>
          <TextInput
            value={reason}
            onChangeText={setReason}

            placeholderTextColor={C.textMuted}
            style={{ backgroundColor: C.surface2, borderRadius: 10, padding: 14, color: C.textPrimary, fontSize: 14, fontFamily: 'Inter_400Regular', marginBottom: 12, borderWidth: 1, borderColor: C.line }}
          />
          <TextInput
            value={description}
            onChangeText={setDescription}

            placeholderTextColor={C.textMuted}
            multiline
            numberOfLines={3}
            style={{ backgroundColor: C.surface2, borderRadius: 10, padding: 14, color: C.textPrimary, fontSize: 14, fontFamily: 'Inter_400Regular', marginBottom: 20, minHeight: 80, textAlignVertical: 'top', borderWidth: 1, borderColor: C.line }}
          />
          <View style={{ flexDirection: 'row', gap: 12 }}>
            <TouchableOpacity onPress={onClose} style={{ flex: 1, height: 52, borderRadius: 12, borderWidth: 1, borderColor: C.line, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ color: C.textSecondary, fontSize: 15, fontFamily: 'Inter_500Medium' }}>{es ? 'Cancelar' : 'Cancel'}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={handleSubmit}
              disabled={saving}
              style={{ flex: 2, height: 52, borderRadius: 12, backgroundColor: C.danger, alignItems: 'center', justifyContent: 'center', opacity: saving ? 0.7 : 1 }}
              activeOpacity={0.85}
            >
              {saving ? <ActivityIndicator color="#FFF" /> : (
                <Text style={{ color: '#FFF', fontSize: 15, fontFamily: 'Jakarta_600SemiBold' }}>{es ? 'Enviar Disputa' : 'Submit Dispute'}</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}
