import { useEffect } from 'react';
import { Tabs, Slot, useRootNavigationState, useRouter } from 'expo-router';
import { homeRouteForRole } from '@/lib/userUtils';
import { useTabsResponsive, tabsScreenLayout } from '@/hooks/useResponsive';
import { C } from '@/constants/theme';
import TabIcon from '@/components/ui/TabIcon';
import { useAuthStore } from '@/store/authStore';
import { useLang } from '@/context/LanguageContext';
import AppTabBar from '@/components/nav/AppTabBar';

export default function EmployeeLayout() {
  const responsive = useTabsResponsive({
    backgroundColor: '#FFFFFF', borderTopColor: C.line, borderTopWidth: 1,
    height: 80, paddingBottom: 16, paddingTop: 10,
  });
  const rootNavState = useRootNavigationState();
  const router = useRouter();
  const { user, loading } = useAuthStore();
  const { lang } = useLang();
  const es = lang === 'es';

  // Only employees belong here
  useEffect(() => {
    if (!rootNavState?.key || loading) return;
    if (user !== undefined && user?.role !== 'employee') {
      router.replace(homeRouteForRole(user?.role) as any);
    }
  }, [rootNavState?.key, user?.role, user?.id, loading]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!rootNavState?.key) return <Slot />;
  if (loading) return null;
  if (!user || user.role !== 'employee') return <Slot />;

  return (
    <Tabs
      screenLayout={tabsScreenLayout}
      tabBar={(tabProps) => <AppTabBar {...tabProps} />}
      screenOptions={{ headerShown: false, tabBarActiveTintColor: C.accent, tabBarInactiveTintColor: C.textMuted, ...responsive }}
    >
      <Tabs.Screen name="home"    options={{ title: es ? 'Mis trabajos' : 'My Jobs', tabBarIcon: ({ focused }) => <TabIcon name="briefcase" focused={focused} /> }} />
      <Tabs.Screen name="profile" options={{ title: es ? 'Perfil' : 'Profile',       tabBarIcon: ({ focused }) => <TabIcon name="user" focused={focused} /> }} />
      <Tabs.Screen name="job"     options={{ href: null }} />
    </Tabs>
  );
}
