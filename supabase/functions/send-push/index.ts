// Edge Function: send-push
// Called by the DB trigger on notifications INSERT (service-role key).
// Sends the notification to the user's phone through Expo push.

import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { isServiceCaller, unauthorized } from '../_shared/auth.ts';

const supabase = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
);

serve(async (req) => {
  if (!isServiceCaller(req)) return unauthorized();
  try {
    const n = await req.json();
    if (!n?.user_id) return new Response(JSON.stringify({ skipped: 'no user' }), { status: 200 });

    // The token lives on the profile row (companies / independents / clients), users as fallback.
    let u: { push_token?: string | null; preferred_language?: string | null } | null = null;
    for (const table of ['companies', 'independents', 'clients', 'users']) {
      const col = table === 'users' ? 'id' : 'user_id';
      const { data } = await supabase.from(table).select('push_token, preferred_language').eq(col, n.user_id).maybeSingle();
      if (data) { u = data; if (data.push_token) break; }
    }
    const token = u?.push_token;
    if (!token || !String(token).startsWith('ExponentPushToken')) {
      return new Response(JSON.stringify({ skipped: 'no token' }), { status: 200 });
    }
    const es = u?.preferred_language === 'es';

    const res = await fetch('https://exp.host/--/api/v2/push/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        to: token,
        sound: 'default',
        title: es ? n.title_es : n.title_en,
        body: es ? n.body_es : n.body_en,
        data: { ...(n.data ?? {}), type: n.type },
      }),
    });
    return new Response(JSON.stringify({ sent: res.ok }), { status: 200 });
  } catch (e) {
    return new Response(JSON.stringify({ error: String(e) }), { status: 500 });
  }
});
