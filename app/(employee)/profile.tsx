/** Employee — profile: info, language, change password, sign out, delete account */
import { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, TextInput, ScrollView, Platform } from 'react-native';
import { useRouter } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { useAuthStore } from '@/store/authStore';
import { useLang } from '@/context/LanguageContext';
import { supabase } from '@/lib/supabase';
import { C } from '@/constants/theme';
import LanguageToggle from '@/components/ui/LanguageToggle';
import LegalLinks from '@/components/ui/LegalLinks';
import DeleteAccountButton from '@/components/ui/DeleteAccountButton';
import { notify } from '@/lib/dialog';

const F = { r: 'Inter_400Regular', s: 'Inter_600SemiBold', b: 'Inter_700Bold' };

export default function EmployeeProfile() {
  const { user, signOut } = useAuthStore();
  const { lang } = useLang();
  const es = lang === 'es';
  const router = useRouter();
  const [emp, setEmp] = useState<any>(null);
  const [pw, setPw] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!user?.id) return;
    supabase.from('employees').select('full_name, phone, email, company_name').eq('user_id', user.id).maybeSingle()
      .then(({ data }) => setEmp(data));
  }, [user?.id]);

  const changePassword = async () => {
    if (pw.length < 8) { notify(es ? 'La contraseña debe tener al menos 8 caracteres' : 'Password must be at least 8 characters'); return; }
    setSaving(true);
    const { error } = await supabase.auth.updateUser({ password: pw });
    setSaving(false);
    if (error) notify('Error', error.message);
    else { setPw(''); notify(es ? 'Contraseña actualizada' : 'Password updated'); }
  };

  const doSignOut = async () => {
    await signOut();
    if (Platform.OS === 'web') (window as any).location.href = '/';
    else router.replace('/(auth)/welcome' as any);
  };

  return (
    <ScrollView style={{ flex: 1, backgroundColor: C.background }} contentContainerStyle={{ padding: 20, paddingTop: 56, paddingBottom: 48 }}>
      <Text style={{ color: C.textPrimary, fontSize: 28, fontFamily: F.b, marginBottom: 16 }}>{es ? 'Perfil' : 'Profile'}</Text>

      <View style={{ backgroundColor: C.surface, borderRadius: 16, borderWidth: 1, borderColor: C.line, padding: 16, marginBottom: 14 }}>
        <Text style={{ color: C.textPrimary, fontSize: 18, fontFamily: F.s }}>{emp?.full_name ?? '—'}</Text>
        <Text style={{ color: C.textSecondary, fontSize: 13, fontFamily: F.r, marginTop: 2 }}>{emp?.email ?? user?.email}</Text>
        {!!emp?.phone && <Text style={{ color: C.textSecondary, fontSize: 13, fontFamily: F.r }}>{emp.phone}</Text>}
        {!!emp?.company_name && (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 10 }}>
            <Feather name="briefcase" size={14} color={C.accent2} />
            <Text style={{ color: C.accent2, fontSize: 13, fontFamily: F.s }}>{emp.company_name}</Text>
          </View>
        )}
      </View>

      <View style={{ backgroundColor: C.surface, borderRadius: 16, borderWidth: 1, borderColor: C.line, padding: 16, marginBottom: 14 }}>
        <Text style={{ color: C.textPrimary, fontSize: 14, fontFamily: F.s, marginBottom: 12 }}>{es ? 'Idioma' : 'Language'}</Text>
        <LanguageToggle />
      </View>

      <View style={{ backgroundColor: C.surface, borderRadius: 16, borderWidth: 1, borderColor: C.line, padding: 16, marginBottom: 14 }}>
        <Text style={{ color: C.textPrimary, fontSize: 14, fontFamily: F.s, marginBottom: 10 }}>{es ? 'Cambiar contraseña' : 'Change password'}</Text>
        <TextInput
          value={pw} onChangeText={setPw} secureTextEntry autoCapitalize="none"
          placeholder={es ? 'Nueva contraseña (mín. 8)' : 'New password (min. 8)'} placeholderTextColor={C.textMuted}
          style={{ borderWidth: 1, borderColor: C.line, borderRadius: 10, padding: 12, color: C.textPrimary, fontFamily: F.r, marginBottom: 10 }}
        />
        <TouchableOpacity onPress={changePassword} disabled={saving} style={{ backgroundColor: C.accent, borderRadius: 10, paddingVertical: 12, alignItems: 'center', opacity: saving ? 0.6 : 1 }}>
          <Text style={{ color: '#FFF', fontFamily: F.s }}>{es ? 'Actualizar' : 'Update'}</Text>
        </TouchableOpacity>
      </View>

      <TouchableOpacity onPress={doSignOut} style={{ backgroundColor: C.surface, borderWidth: 1, borderColor: C.line, borderRadius: 16, height: 52, alignItems: 'center', justifyContent: 'center', marginBottom: 6 }}>
        <Text style={{ color: C.danger, fontSize: 15, fontFamily: F.s }}>{es ? 'Cerrar sesión' : 'Sign out'}</Text>
      </TouchableOpacity>
      <LegalLinks />
      <DeleteAccountButton />
    </ScrollView>
  );
}
