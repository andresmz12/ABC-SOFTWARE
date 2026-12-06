import React from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { C } from '@/constants/theme';
import { useLang } from '@/context/LanguageContext';

function Fallback({ message, onRetry }: { message?: string; onRetry: () => void }) {
  const { lang } = useLang();
  const es = lang === 'es';
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: C.background, padding: 32 }}>
      <View style={{ width: 72, height: 72, borderRadius: 36, backgroundColor: `${C.danger}15`, alignItems: 'center', justifyContent: 'center', marginBottom: 20 }}>
        <Feather name="alert-triangle" size={30} color={C.danger} />
      </View>
      <Text style={{ color: C.textPrimary, fontSize: 20, fontFamily: 'Jakarta_700Bold', marginBottom: 8, textAlign: 'center' }}>
        {es ? 'Algo salió mal' : 'Something went wrong'}
      </Text>
      <Text style={{ color: C.textSecondary, fontSize: 13, fontFamily: 'Inter_400Regular', textAlign: 'center', marginBottom: 28, lineHeight: 20 }}>
        {message ?? (es ? 'Ocurrió un error inesperado. Inténtalo de nuevo.' : 'An unexpected error occurred. Please try again.')}
      </Text>
      <TouchableOpacity onPress={onRetry} style={{ backgroundColor: C.accent, borderRadius: 12, paddingHorizontal: 28, paddingVertical: 14 }} activeOpacity={0.85}>
        <Text style={{ color: '#FFF', fontFamily: 'Jakarta_600SemiBold', fontSize: 15 }}>{es ? 'Intentar de nuevo' : 'Try Again'}</Text>
      </TouchableOpacity>
    </View>
  );
}

interface State { hasError: boolean; error?: Error }

export default class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('[ErrorBoundary]', error, info);
  }

  render() {
    if (this.state.hasError) {
      return <Fallback message={this.state.error?.message} onRetry={() => this.setState({ hasError: false, error: undefined })} />;
    }
    return this.props.children;
  }
}
