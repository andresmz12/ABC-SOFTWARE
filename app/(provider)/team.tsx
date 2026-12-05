/** Company — manage field employees (create logins, reset password, deactivate) */
import { useState, useCallback } from 'react';
import {
  View, Text, FlatList, TouchableOpacity, Modal, TextInput, ActivityIndicator, ScrollView, Share, Platform,
} from 'react-native';
import { useRouter, useFocusEffect } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { useAuthStore } from '@/store/authStore';
import { useLang } from '@/context/LanguageContext';
import { C } from '@/constants/theme';
import {
  createEmployee, generatePassword, listEmployees, resetEmployeePassword, setEmployeeStatus,
} from '@/lib/reportService';
import { confirmAction, notify } from '@/lib/dialog';
import type { Employee } from '@/types';

const F = { r: 'Inter_400Regular', s: 'Inter_600SemiBold', b: 'Inter_700Bold' };

export default function Team() {
  const { user } = useAuthStore();
  const { lang } = useLang();
  const es = lang === 'es';
  const router = useRouter();

  const [rows, setRows] = useState<Employee[]>([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState<{ open: boolean; name: string; email: string; phone: string; password: string }>(
    { open: false, name: '', email: '', phone: '', password: '' });
  const [creds, setCreds] = useState<{ name: string; email: string; password: string } | null>(null);
  const [pwTarget, setPwTarget] = useState<Employee | null>(null);
  const [newPw, setNewPw] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!user?.id) return;
    try { setRows(await listEmployees(user.id)); }
    catch (e: any) { notify('Error', e.message); }
    finally { setLoading(false); }
  }, [user?.id]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  if (user && user.role !== 'company') {
    return (
      <View style={{ flex: 1, backgroundColor: C.background, alignItems: 'center', justifyContent: 'center', padding: 32 }}>
        <Text style={{ color: C.textSecondary, textAlign: 'center', fontFamily: F.r }}>
          {es ? 'Solo las empresas pueden administrar empleados.' : 'Only companies can manage employees.'}
        </Text>
      </View>
    );
  }

  const openForm = () => setForm({ open: true, name: '', email: '', phone: '', password: generatePassword() });

  const create = async () => {
    setBusy(true);
    try {
      await createEmployee({ full_name: form.name, email: form.email, phone: form.phone, password: form.password, language: lang === 'es' ? 'es' : 'en' });
      setCreds({ name: form.name.trim(), email: form.email.trim().toLowerCase(), password: form.password });
      setForm((f) => ({ ...f, open: false }));
      load();
    } catch (e: any) {
      notify(es ? 'No se pudo crear' : 'Could not create', e.message);
    } finally { setBusy(false); }
  };

  const shareCreds = async () => {
    if (!creds) return;
    const msg = es
      ? `Hola ${creds.name}, ya puedes entrar a ProVendor.\nCorreo: ${creds.email}\nContraseña temporal: ${creds.password}\nCámbiala en Perfil después de entrar.`
      : `Hi ${creds.name}, you can now sign in to ProVendor.\nEmail: ${creds.email}\nTemporary password: ${creds.password}\nChange it in Profile after signing in.`;
    try {
      if (Platform.OS === 'web' && (navigator as any).clipboard) {
        await (navigator as any).clipboard.writeText(msg);
        notify(es ? 'Copiado al portapapeles' : 'Copied to clipboard');
      } else {
        await Share.share({ message: msg });
      }
    } catch { /* user dismissed */ }
  };

  const toggle = (e: Employee) => {
    const next = e.status === 'active' ? 'inactive' : 'active';
    confirmAction(
      next === 'inactive' ? (es ? 'Desactivar empleado' : 'Deactivate employee') : (es ? 'Reactivar empleado' : 'Reactivate employee'),
      next === 'inactive'
        ? (es ? `${e.full_name} ya no podrá entrar a la app.` : `${e.full_name} will no longer be able to sign in.`)
        : e.full_name,
      es ? 'Confirmar' : 'Confirm', es ? 'Cancelar' : 'Cancel',
      async () => { try { await setEmployeeStatus(e.id, next); load(); } catch (err: any) { notify('Error', err.message); } },
    );
  };

  const doReset = async () => {
    if (!pwTarget) return;
    setBusy(true);
    try {
      await resetEmployeePassword(pwTarget.id, newPw);
      setCreds({ name: pwTarget.full_name, email: pwTarget.email, password: newPw });
      setPwTarget(null);
    } catch (e: any) { notify('Error', e.message); }
    finally { setBusy(false); }
  };

  const input = { borderWidth: 1, borderColor: C.line, borderRadius: 10, padding: 12, color: C.textPrimary, fontFamily: F.r, fontSize: 14, marginBottom: 10, backgroundColor: C.surface } as const;

  return (
    <View style={{ flex: 1, backgroundColor: C.background }}>
      <View style={{ paddingHorizontal: 20, paddingTop: 56, paddingBottom: 14, backgroundColor: C.surface, borderBottomWidth: 1, borderBottomColor: C.line, flexDirection: 'row', alignItems: 'center' }}>
        <TouchableOpacity onPress={() => router.back()} style={{ marginRight: 12 }}>
          <Feather name="arrow-left" size={20} color={C.textPrimary} />
        </TouchableOpacity>
        <Text style={{ flex: 1, color: C.textPrimary, fontSize: 22, fontFamily: F.b }}>{es ? 'Mi equipo' : 'My Team'}</Text>
        <TouchableOpacity onPress={openForm} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: C.accent, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8 }}>
          <Feather name="user-plus" size={15} color="#FFF" />
          <Text style={{ color: '#FFF', fontFamily: F.s, fontSize: 13 }}>{es ? 'Agregar' : 'Add'}</Text>
        </TouchableOpacity>
      </View>

      {loading ? (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator color={C.accent} /></View>
      ) : (
        <FlatList
          data={rows}
          keyExtractor={(e) => e.id}
          contentContainerStyle={{ padding: 16, flexGrow: 1 }}
          ListHeaderComponent={
            <Text style={{ color: C.textSecondary, fontSize: 13, fontFamily: F.r, lineHeight: 19, marginBottom: 14 }}>
              {es ? 'Crea un acceso para cada empleado. Ellos suben fotos y notas de los trabajos que les asignes y tú revisas todo antes de enviarlo.'
                  : 'Create a login for each employee. They upload photos and notes for the jobs you assign and you review everything before sending it.'}
            </Text>
          }
          ListEmptyComponent={
            <View style={{ alignItems: 'center', marginTop: 40 }}>
              <Feather name="users" size={34} color={C.textMuted} />
              <Text style={{ color: C.textMuted, marginTop: 10, fontFamily: F.r }}>{es ? 'Aún no tienes empleados.' : 'No employees yet.'}</Text>
            </View>
          }
          renderItem={({ item }) => (
            <View style={{ backgroundColor: C.surface, borderRadius: 14, borderWidth: 1, borderColor: C.line, padding: 14, marginBottom: 10, opacity: item.status === 'active' ? 1 : 0.6 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: C.textPrimary, fontSize: 15, fontFamily: F.s }}>{item.full_name}</Text>
                  <Text style={{ color: C.textMuted, fontSize: 12, fontFamily: F.r }}>{item.email}{item.phone ? ` · ${item.phone}` : ''}</Text>
                </View>
                <View style={{ backgroundColor: item.status === 'active' ? `${C.success}22` : C.surface2, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 3 }}>
                  <Text style={{ color: item.status === 'active' ? C.success : C.textMuted, fontSize: 11, fontFamily: F.s }}>
                    {item.status === 'active' ? (es ? 'Activo' : 'Active') : (es ? 'Inactivo' : 'Inactive')}
                  </Text>
                </View>
              </View>
              <View style={{ flexDirection: 'row', gap: 16, marginTop: 10, paddingTop: 10, borderTopWidth: 1, borderTopColor: C.line }}>
                <TouchableOpacity onPress={() => { setNewPw(generatePassword()); setPwTarget(item); }}>
                  <Text style={{ color: C.accent2, fontSize: 13, fontFamily: F.s }}>{es ? 'Nueva contraseña' : 'Reset password'}</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={() => toggle(item)}>
                  <Text style={{ color: item.status === 'active' ? C.danger : C.success, fontSize: 13, fontFamily: F.s }}>
                    {item.status === 'active' ? (es ? 'Desactivar' : 'Deactivate') : (es ? 'Reactivar' : 'Reactivate')}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          )}
        />
      )}

      {/* Create */}
      <Modal visible={form.open} transparent animationType="slide" onRequestClose={() => setForm((f) => ({ ...f, open: false }))}>
        <View style={{ flex: 1, backgroundColor: 'rgba(13,27,42,0.55)', justifyContent: 'flex-end' }}>
          <View style={{ backgroundColor: C.background, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, paddingBottom: 32 }}>
            <Text style={{ color: C.textPrimary, fontSize: 18, fontFamily: F.b, marginBottom: 14 }}>{es ? 'Nuevo empleado' : 'New employee'}</Text>
            <ScrollView keyboardShouldPersistTaps="handled">
              <TextInput style={input} placeholder={es ? 'Nombre completo' : 'Full name'} placeholderTextColor={C.textMuted} value={form.name} onChangeText={(v) => setForm((f) => ({ ...f, name: v }))} />
              <TextInput style={input} placeholder={es ? 'Correo (será su usuario)' : 'Email (their username)'} placeholderTextColor={C.textMuted} autoCapitalize="none" keyboardType="email-address" value={form.email} onChangeText={(v) => setForm((f) => ({ ...f, email: v }))} />
              <TextInput style={input} placeholder={es ? 'Teléfono (opcional)' : 'Phone (optional)'} placeholderTextColor={C.textMuted} keyboardType="phone-pad" value={form.phone} onChangeText={(v) => setForm((f) => ({ ...f, phone: v }))} />
              <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                <TextInput style={[input, { flex: 1, marginBottom: 0 }]} autoCapitalize="none" value={form.password} onChangeText={(v) => setForm((f) => ({ ...f, password: v }))} />
                <TouchableOpacity onPress={() => setForm((f) => ({ ...f, password: generatePassword() }))} style={{ padding: 10 }}>
                  <Feather name="refresh-cw" size={18} color={C.accent} />
                </TouchableOpacity>
              </View>
              <Text style={{ color: C.textMuted, fontSize: 12, fontFamily: F.r, marginTop: 6, marginBottom: 14 }}>
                {es ? 'Contraseña temporal (mín. 8). El empleado podrá cambiarla en su perfil.' : 'Temporary password (min. 8). The employee can change it in their profile.'}
              </Text>
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <TouchableOpacity onPress={() => setForm((f) => ({ ...f, open: false }))} style={{ flex: 1, borderWidth: 1, borderColor: C.line, borderRadius: 12, paddingVertical: 13, alignItems: 'center' }}>
                  <Text style={{ color: C.textSecondary, fontFamily: F.s }}>{es ? 'Cancelar' : 'Cancel'}</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={create} disabled={busy} style={{ flex: 1, backgroundColor: C.accent, borderRadius: 12, paddingVertical: 13, alignItems: 'center', opacity: busy ? 0.6 : 1 }}>
                  {busy ? <ActivityIndicator color="#FFF" /> : <Text style={{ color: '#FFF', fontFamily: F.s }}>{es ? 'Crear acceso' : 'Create login'}</Text>}
                </TouchableOpacity>
              </View>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Reset password */}
      <Modal visible={!!pwTarget} transparent animationType="fade" onRequestClose={() => setPwTarget(null)}>
        <View style={{ flex: 1, backgroundColor: 'rgba(13,27,42,0.55)', justifyContent: 'center', padding: 24 }}>
          <View style={{ backgroundColor: C.background, borderRadius: 20, padding: 20 }}>
            <Text style={{ color: C.textPrimary, fontSize: 17, fontFamily: F.b, marginBottom: 4 }}>{es ? 'Nueva contraseña' : 'New password'}</Text>
            <Text style={{ color: C.textSecondary, fontSize: 13, fontFamily: F.r, marginBottom: 12 }}>{pwTarget?.full_name}</Text>
            <TextInput style={input} autoCapitalize="none" value={newPw} onChangeText={setNewPw} />
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <TouchableOpacity onPress={() => setPwTarget(null)} style={{ flex: 1, borderWidth: 1, borderColor: C.line, borderRadius: 12, paddingVertical: 12, alignItems: 'center' }}>
                <Text style={{ color: C.textSecondary, fontFamily: F.s }}>{es ? 'Cancelar' : 'Cancel'}</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={doReset} disabled={busy} style={{ flex: 1, backgroundColor: C.accent, borderRadius: 12, paddingVertical: 12, alignItems: 'center', opacity: busy ? 0.6 : 1 }}>
                <Text style={{ color: '#FFF', fontFamily: F.s }}>{es ? 'Guardar' : 'Save'}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Credentials to hand over */}
      <Modal visible={!!creds} transparent animationType="fade" onRequestClose={() => setCreds(null)}>
        <View style={{ flex: 1, backgroundColor: 'rgba(13,27,42,0.55)', justifyContent: 'center', padding: 24 }}>
          <View style={{ backgroundColor: C.background, borderRadius: 20, padding: 20 }}>
            <Feather name="check-circle" size={28} color={C.success} />
            <Text style={{ color: C.textPrimary, fontSize: 17, fontFamily: F.b, marginTop: 8 }}>{es ? 'Acceso listo' : 'Login ready'}</Text>
            <Text style={{ color: C.textSecondary, fontSize: 13, fontFamily: F.r, marginVertical: 8 }}>
              {es ? 'Compártelo con el empleado. Esta contraseña no se vuelve a mostrar.' : 'Share it with the employee. This password is not shown again.'}
            </Text>
            <View style={{ backgroundColor: C.surface, borderRadius: 12, borderWidth: 1, borderColor: C.line, padding: 12, marginBottom: 14 }}>
              <Text style={{ color: C.textPrimary, fontFamily: F.s }}>{creds?.name}</Text>
              <Text style={{ color: C.textSecondary, fontFamily: F.r, marginTop: 4 }}>{creds?.email}</Text>
              <Text selectable style={{ color: C.textPrimary, fontFamily: F.b, fontSize: 16, marginTop: 4, letterSpacing: 0.5 }}>{creds?.password}</Text>
            </View>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <TouchableOpacity onPress={shareCreds} style={{ flex: 1, borderWidth: 1, borderColor: C.accent, borderRadius: 12, paddingVertical: 12, alignItems: 'center' }}>
                <Text style={{ color: C.accent, fontFamily: F.s }}>{Platform.OS === 'web' ? (es ? 'Copiar' : 'Copy') : (es ? 'Compartir' : 'Share')}</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={() => setCreds(null)} style={{ flex: 1, backgroundColor: C.accent, borderRadius: 12, paddingVertical: 12, alignItems: 'center' }}>
                <Text style={{ color: '#FFF', fontFamily: F.s }}>{es ? 'Listo' : 'Done'}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}
