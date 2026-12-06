import { useState, useEffect } from 'react';
import { homeRouteForRole } from '@/lib/userUtils';
import { useTabsResponsive, tabsScreenLayout } from '@/hooks/useResponsive';
import { Tabs, Slot, useRootNavigationState, useRouter } from 'expo-router';
import { C } from '@/constants/theme';
import TabIcon from '@/components/ui/TabIcon';
import { supabase } from '@/lib/supabase';
import { useAuthStore } from '@/store/authStore';
import { useLang } from '@/context/LanguageContext';
import AppTabBar from '@/components/nav/AppTabBar';

export default function ClientLayout() {
  const responsive = useTabsResponsive({
      backgroundColor: '#FFFFFF',
      borderTopColor: C.line,
      borderTopWidth: 1,
      height: 80,
      paddingBottom: 16,
      paddingTop: 10,
    });
  const { lang } = useLang();
  const es = lang === 'es';
  const rootNavState = useRootNavigationState();
  const router = useRouter();
  const { user, loading } = useAuthStore();
  const [unread, setUnread] = useState(0);
  const [notifUnread, setNotifUnread] = useState(0);

  useEffect(() => {
    if (!user?.id) return;
    let chatId: string | null = null;

    const fetchUnread = async () => {
      if (!chatId) {
        const { data } = await supabase
          .from('chats').select('id').eq('user_id', user.id).maybeSingle();
        if (!data) { setUnread(0); return; }
        chatId = data.id;
      }
      const { count } = await supabase
        .from('messages').select('id', { count: 'exact', head: true })
        .eq('chat_id', chatId).neq('sender_id', user.id).eq('read', false);
      setUnread(count ?? 0);
    };

    fetchUnread();

    const ch = supabase
      .channel(`client-support-badge:${user.id}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, fetchUnread)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'messages' }, fetchUnread)
      .subscribe();

    return () => { supabase.removeChannel(ch); };
  }, [user?.id]);

  useEffect(() => {
    if (!user?.id) return;

    const fetchNotifUnread = async () => {
      const { count } = await supabase
        .from('notifications')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', user.id)
        .eq('read', false);
      setNotifUnread(count ?? 0);
    };

    fetchNotifUnread();

    const ch = supabase
      .channel(`client-notif-badge:${user.id}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications', filter: `user_id=eq.${user.id}` }, fetchNotifUnread)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'notifications', filter: `user_id=eq.${user.id}` }, fetchNotifUnread)
      .subscribe();

    return () => { supabase.removeChannel(ch); };
  }, [user?.id]);

  // Security guard: redirect non-clients out of client area
  useEffect(() => {
    if (!rootNavState?.key || loading) return;
    if (user !== undefined && user?.role !== 'client') {
      router.replace(homeRouteForRole(user?.role) as any);
    }
  }, [rootNavState?.key, user?.role, user?.id, loading]);

  if (!rootNavState?.key) return <Slot />;
  // Deep link / F5 reload: wait for the session to be restored instead of flashing or redirecting.
  if (loading) return null;
  if (!user || user.role !== 'client') return <Slot />;

  return (
    <Tabs
      screenLayout={tabsScreenLayout}
      tabBar={(tabProps) => <AppTabBar {...tabProps} />}
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: C.accent,
        tabBarInactiveTintColor: C.textMuted,
        ...responsive,
      }}
    >
      <Tabs.Screen name="home"             options={{ title: es ? 'Inicio' : 'Home',     tabBarIcon: ({ focused }) => <TabIcon name="home"         focused={focused} /> }} />
      <Tabs.Screen name="post-job"         options={{ title: es ? 'Publicar' : 'Post Job', tabBarIcon: ({ focused }) => <TabIcon name="plus-circle"  focused={focused} /> }} />
      <Tabs.Screen name="my-requests"      options={{ title: es ? 'Solicitudes' : 'Requests', tabBarIcon: ({ focused }) => <TabIcon name="list"         focused={focused} /> }} />
      <Tabs.Screen name="browse-providers" options={{ title: es ? 'Explorar' : 'Browse',   tabBarIcon: ({ focused }) => <TabIcon name="search"       focused={focused} /> }} />
      <Tabs.Screen
        name="support"
        options={{
          title: es ? 'Soporte' : 'Support',
          tabBarIcon: ({ focused }) => <TabIcon name="message-circle" focused={focused} />,
          tabBarBadge: unread > 0 ? unread : undefined,
          tabBarBadgeStyle: { backgroundColor: C.danger, fontSize: 10, minWidth: 18, height: 18, borderRadius: 9 },
        }}
      />
      <Tabs.Screen
        name="notifications"
        options={{
          title: es ? 'Alertas' : 'Alerts',
          tabBarIcon: ({ focused }) => <TabIcon name="bell" focused={focused} />,
          tabBarBadge: notifUnread > 0 ? notifUnread : undefined,
          tabBarBadgeStyle: { backgroundColor: C.danger, fontSize: 10, minWidth: 18, height: 18, borderRadius: 9 },
        }}
      />
      <Tabs.Screen name="profile"          options={{ title: es ? 'Perfil' : 'Profile',  tabBarIcon: ({ focused }) => <TabIcon name="user"         focused={focused} /> }} />
      <Tabs.Screen name="job-offers"       options={{ href: null }} />
      <Tabs.Screen name="provider-detail"  options={{ href: null }} />
      <Tabs.Screen name="payments"         options={{ href: null }} />
      <Tabs.Screen name="invoices"         options={{ href: null }} />
    </Tabs>
  );
}
