import { useState } from 'react';
import { View, Text, TouchableOpacity, ScrollView, ActivityIndicator, Platform } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useForm, Controller } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Feather } from '@expo/vector-icons';
import { supabase } from '@/lib/supabase';
import { useLang } from '@/context/LanguageContext';
import Input from '@/components/ui/Input';
import { C } from '@/constants/theme';

const schema = z.object({ email: z.string().email() });
type FormData = z.infer<typeof schema>;

export default function ForgotPassword() {
  const router = useRouter();
  const { t, lang } = useLang();
  const es = lang === 'es';
  const insets = useSafeAreaInsets();
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const { control, handleSubmit, formState: { errors } } = useForm<FormData>({
    resolver: zodResolver(schema),
  });

  const onSubmit = async (data: FormData) => {
    setLoading(true);
    setError(null);
    // On web, Supabase parses the recovery session straight out of this URL's hash
    // (detectSessionInUrl in lib/supabase.ts), so it must be a real https origin.
    // On native there's no browser to land in, so the deep link scheme is used instead
    // and app/(auth)/reset-password.tsx extracts the tokens itself.
    const redirectTo =
      Platform.OS === 'web' && typeof window !== 'undefined'
        ? `${window.location.origin}/reset-password`
        : 'provendor://reset-password';

    const { error: resetError } = await supabase.auth.resetPasswordForEmail(data.email, {
      redirectTo,
    });
    setLoading(false);
    if (resetError) {
      setError(resetError.message);
    } else {
      setSent(true);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: C.background }}>
      <ScrollView contentContainerStyle={{ flexGrow: 1, padding: 24, paddingTop: insets.top + 12 }} keyboardShouldPersistTaps="handled">
        <TouchableOpacity
          onPress={() => router.back()}
          style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 32 }}
        >
          <Feather name="arrow-left" size={20} color={C.textSecondary} />
          <Text style={{ color: C.textSecondary, fontSize: 14, fontFamily: 'Inter_400Regular', marginLeft: 8 }}>
            {t('common.back')}
          </Text>
        </TouchableOpacity>

        <Text style={{ color: C.textPrimary, fontSize: 32, fontFamily: 'Jakarta_700Bold', marginBottom: 4 }}>
          {es ? 'Restablecer Contraseña' : 'Reset Password'}
        </Text>
        <Text style={{ color: C.textSecondary, fontSize: 15, fontFamily: 'Inter_400Regular', marginBottom: 32 }}>
          {es
            ? 'Ingresa tu correo y te enviaremos un enlace para restablecer.'
            : "Enter your email and we'll send you a reset link."}
        </Text>

        {sent ? (
          <View style={{
            backgroundColor: C.surface,
            borderRadius: 20,
            padding: 32,
            alignItems: 'center',
            borderWidth: 1,
            borderColor: C.success,
          }}>
            <View style={{
              width: 72,
              height: 72,
              backgroundColor: '#D1FAE5',
              borderRadius: 36,
              alignItems: 'center',
              justifyContent: 'center',
              marginBottom: 20,
            }}>
              <Feather name="mail" size={32} color={C.success} />
            </View>
            <Text style={{ color: C.textPrimary, fontSize: 20, fontFamily: 'Jakarta_700Bold', marginBottom: 8 }}>
              {es ? 'Revisa tu correo' : 'Check your email'}
            </Text>
            <Text style={{
              color: C.textSecondary,
              fontSize: 14,
              fontFamily: 'Inter_400Regular',
              textAlign: 'center',
              lineHeight: 22,
              marginBottom: 28,
            }}>
              {es
                ? 'Te enviamos un enlace para restablecer la contraseña.'
                : 'We sent a password reset link to your email address.'}
            </Text>
            <TouchableOpacity onPress={() => router.replace('/(auth)/login' as any)}>
              <Text style={{ color: C.accent, fontSize: 15, fontFamily: 'Jakarta_600SemiBold' }}>
                {es ? 'Volver a Iniciar Sesión' : 'Back to Sign In'}
              </Text>
            </TouchableOpacity>
          </View>
        ) : (
          <>
            {error && (
              <View style={{
                backgroundColor: '#FFE4E6',
                borderRadius: 12,
                padding: 12,
                marginBottom: 16,
                borderWidth: 1,
                borderColor: C.danger,
              }}>
                <Text style={{ color: C.danger, fontSize: 13, fontFamily: 'Inter_400Regular' }}>{error}</Text>
              </View>
            )}

            <Controller
              control={control}
              name="email"
              render={({ field: { onChange, value } }) => (
                <Input
                  label={t('auth.email')}
                  value={value}
                  onChangeText={onChange}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  iconName="mail"
                  error={errors.email?.message}
                />
              )}
            />

            <TouchableOpacity
              onPress={handleSubmit(onSubmit)}
              disabled={loading}
              style={{
                backgroundColor: C.accent,
                borderRadius: 12,
                height: 56,
                alignItems: 'center',
                justifyContent: 'center',
                opacity: loading ? 0.6 : 1,
                marginTop: 8,
              }}
              activeOpacity={0.85}
            >
              {loading ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text style={{ color: '#FFFFFF', fontSize: 16, fontFamily: 'Jakarta_600SemiBold' }}>
                  {es ? 'Enviar Enlace' : 'Send Reset Link'}
                </Text>
              )}
            </TouchableOpacity>
          </>
        )}
      </ScrollView>
    </View>
  );
}
