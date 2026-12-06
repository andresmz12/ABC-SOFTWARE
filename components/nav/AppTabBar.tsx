import { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, ScrollView, Platform } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { BottomTabBar, type BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { useRouter } from 'expo-router';
import { useIsDesktop } from '@/hooks/useResponsive';
import { useAuthStore } from '@/store/authStore';
import { useLang } from '@/context/LanguageContext';
import { confirmAction } from '@/lib/dialog';
import { C } from '@/constants/theme';
import { OnDarkContext } from '@/components/ui/TabIcon';

const COLLAPSED_KEY = 'provendor.sidebar.collapsed';
const FULL_W = 230;
const MINI_W = 72;

function readCollapsed(): boolean {
  try { return Platform.OS === 'web' && window.localStorage.getItem(COLLAPSED_KEY) === '1'; } catch { return false; }
}
function writeCollapsed(v: boolean) {
  try { if (Platform.OS === 'web') window.localStorage.setItem(COLLAPSED_KEY, v ? '1' : '0'); } catch { /* ignore */ }
}

/**
 * Tab bar for every role. Phones keep the normal bottom bar. On a wide web window it becomes a
 * left sidebar that can be collapsed to icons only and has "Sign out" pinned at the bottom.
 */
export default function AppTabBar(props: BottomTabBarProps) {
  const isDesktop = useIsDesktop();
  if (!isDesktop) return <BottomTabBar {...props} />;
  return <Sidebar {...props} />;
}

function Sidebar({ state, descriptors, navigation }: BottomTabBarProps) {
  const router = useRouter();
  const { signOut } = useAuthStore();
  const { lang } = useLang();
  const es = lang === 'es';
  const [collapsed, setCollapsed] = useState(false);
  useEffect(() => { setCollapsed(readCollapsed()); }, []);

  const toggle = () => { setCollapsed((c) => { writeCollapsed(!c); return !c; }); };

  const handleSignOut = () => {
    confirmAction(
      es ? 'Cerrar sesión' : 'Sign out',
      es ? '¿Quieres cerrar tu sesión?' : 'Do you want to sign out?',
      es ? 'Cerrar sesión' : 'Sign out',
      es ? 'Cancelar' : 'Cancel',
      async () => {
        await signOut();
        router.replace('/(auth)/welcome' as any);
      },
    );
  };

  const width = collapsed ? MINI_W : FULL_W;
  const routes = state.routes.filter((r) => {
    const o = descriptors[r.key]?.options as any;
    const style = Array.isArray(o?.tabBarItemStyle) ? Object.assign({}, ...o.tabBarItemStyle) : o?.tabBarItemStyle;
    return style?.display !== 'none';
  });

  return (
    <View style={{ width, minWidth: width, maxWidth: width, backgroundColor: C.navy, paddingTop: 18, paddingBottom: 12, paddingHorizontal: 10 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: collapsed ? 'center' : 'flex-start', paddingHorizontal: collapsed ? 0 : 8, paddingBottom: 18 }}>
        <View style={{ width: 32, height: 32, borderRadius: 9, backgroundColor: C.accent, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ color: '#FFF', fontSize: 16, fontFamily: 'Jakarta_700Bold' }}>P</Text>
        </View>
        {!collapsed && <Text style={{ marginLeft: 10, color: '#FFF', fontSize: 18, fontFamily: 'Jakarta_700Bold', letterSpacing: 0.2 }}>ProVendor</Text>}
      </View>
      <ScrollView style={{ flex: 1 }} showsVerticalScrollIndicator={false}>
        {routes.map((route) => {
          const { options } = descriptors[route.key] as any;
          const focused = state.routes[state.index]?.key === route.key;
          const label = (options.title ?? route.name) as string;
          const badge = options.tabBarBadge;
          const onPress = () => {
            const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
            if (!focused && !event.defaultPrevented) (navigation as any).navigate(route.name, route.params);
          };
          return (
            <TouchableOpacity
              key={route.key}
              onPress={onPress}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel={label}
              style={{
                flexDirection: 'row', alignItems: 'center', justifyContent: collapsed ? 'center' : 'flex-start',
                paddingVertical: 11, paddingHorizontal: collapsed ? 0 : 12, borderRadius: 10, marginBottom: 2,
                backgroundColor: focused ? 'rgba(255,255,255,0.12)' : 'transparent',
              }}
            >
              <View>
                <OnDarkContext.Provider value>{options.tabBarIcon?.({ focused, color: focused ? '#FFFFFF' : '#9FB0C8', size: 20 })}</OnDarkContext.Provider>
                {badge ? (
                  <View style={{ position: 'absolute', top: -6, right: -8, minWidth: 16, height: 16, borderRadius: 8, backgroundColor: C.danger, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 3 }}>
                    <Text style={{ color: '#FFF', fontSize: 9, fontFamily: 'Jakarta_700Bold' }}>{badge}</Text>
                  </View>
                ) : null}
              </View>
              {!collapsed && (
                <Text style={{ marginLeft: 12, fontSize: 14, fontFamily: 'Inter_500Medium', color: focused ? '#FFFFFF' : '#B8C6DB' }} numberOfLines={1}>
                  {label}
                </Text>
              )}
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      <View style={{ borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.12)', paddingTop: 10 }}>
        <TouchableOpacity
          onPress={handleSignOut}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel={es ? 'Cerrar sesión' : 'Sign out'}
          style={{ flexDirection: 'row', alignItems: 'center', justifyContent: collapsed ? 'center' : 'flex-start', paddingVertical: 11, paddingHorizontal: collapsed ? 0 : 12, borderRadius: 10 }}
        >
          <Feather name="log-out" size={20} color="#FF8A8F" />
          {!collapsed && <Text style={{ marginLeft: 12, fontSize: 14, fontFamily: 'Inter_500Medium', color: '#FF8A8F' }}>{es ? 'Cerrar sesión' : 'Sign out'}</Text>}
        </TouchableOpacity>
        <TouchableOpacity
          onPress={toggle}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel={collapsed ? (es ? 'Expandir menú' : 'Expand menu') : (es ? 'Comprimir menú' : 'Collapse menu')}
          style={{ flexDirection: 'row', alignItems: 'center', justifyContent: collapsed ? 'center' : 'flex-start', paddingVertical: 11, paddingHorizontal: collapsed ? 0 : 12, borderRadius: 10 }}
        >
          <Feather name={collapsed ? 'chevrons-right' : 'chevrons-left'} size={20} color="#9FB0C8" />
          {!collapsed && <Text style={{ marginLeft: 12, fontSize: 14, fontFamily: 'Inter_500Medium', color: '#9FB0C8' }}>{es ? 'Comprimir menú' : 'Collapse menu'}</Text>}
        </TouchableOpacity>
      </View>
    </View>
  );
}
