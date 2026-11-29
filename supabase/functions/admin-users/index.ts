// Supabase Edge Function: admin-users
// Permite ao ADMINISTRADOR criar contas de familiares e bloquear/desbloquear
// acesso, sem expor a chave service_role no aplicativo.
//
// Publicação (uma vez):  supabase functions deploy admin-users
// A variável SUPABASE_SERVICE_ROLE_KEY é fornecida automaticamente pelo Supabase
// dentro das Edge Functions — nunca a coloque no código do site.
import { createClient } from 'npm:@supabase/supabase-js@2.119.0';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Método não permitido.' }, 405);

  const url = Deno.env.get('SUPABASE_URL')!;
  const anon = Deno.env.get('SUPABASE_ANON_KEY')!;
  const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

  // 1. Identifica quem chamou (token do usuário logado)
  const authHeader = req.headers.get('Authorization') ?? '';
  const asCaller = createClient(url, anon, { global: { headers: { Authorization: authHeader } } });
  const { data: { user }, error: userErr } = await asCaller.auth.getUser();
  if (userErr || !user) return json({ error: 'Não autenticado.' }, 401);

  const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });

  // 2. Confere se é administrador ativo
  const { data: me } = await admin.from('profiles').select('role, active').eq('id', user.id).maybeSingle();
  if (!me || me.role !== 'admin' || !me.active) return json({ error: 'Apenas o administrador pode fazer isso.' }, 403);

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json({ error: 'Requisição inválida.' }, 400); }

  try {
    if (body.action === 'create') {
      const email = String(body.email ?? '').trim().toLowerCase();
      const participantId = String(body.participant_id ?? '');
      const role = body.role === 'admin' ? 'admin' : 'familiar';
      const password = body.password ? String(body.password) : null;
      if (!EMAIL.test(email)) return json({ error: 'E-mail inválido.' }, 400);
      if (!UUID.test(participantId)) return json({ error: 'Participante inválido.' }, 400);
      if (password !== null && password.length < 8) return json({ error: 'A senha deve ter pelo menos 8 caracteres.' }, 400);

      const { data: part } = await admin.from('participants').select('id, active').eq('id', participantId).maybeSingle();
      if (!part) return json({ error: 'Participante não encontrado.' }, 400);
      const { data: taken } = await admin.from('profiles').select('id').eq('participant_id', participantId).maybeSingle();
      if (taken) return json({ error: 'Este participante já está vinculado a outra conta.' }, 409);

      let newUserId: string;
      if (password) {
        const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
        if (error) return json({ error: traduz(error.message) }, 400);
        newUserId = data.user.id;
      } else {
        const redirectTo = typeof body.redirect_to === 'string' ? body.redirect_to : undefined;
        const { data, error } = await admin.auth.admin.inviteUserByEmail(email, { redirectTo });
        if (error) return json({ error: traduz(error.message) }, 400);
        newUserId = data.user.id;
      }
      // O gatilho on_auth_user_created já criou o perfil (inativo): libera e vincula.
      const { error: upErr } = await admin.from('profiles')
        .upsert({ id: newUserId, email, participant_id: participantId, role, active: true }, { onConflict: 'id' });
      if (upErr) return json({ error: upErr.message }, 400);
      return json({ ok: true, user_id: newUserId });
    }

    if (body.action === 'set_active') {
      const id = String(body.user_id ?? '');
      if (!UUID.test(id)) return json({ error: 'Usuário inválido.' }, 400);
      if (id === user.id && body.active === false) return json({ error: 'Você não pode bloquear a própria conta.' }, 400);
      const { error } = await admin.auth.admin.updateUserById(id, { ban_duration: body.active ? 'none' : '876000h' });
      if (error) return json({ error: error.message }, 400);
      return json({ ok: true });
    }

    return json({ error: 'Ação desconhecida.' }, 400);
  } catch (e) {
    return json({ error: (e as Error).message }, 500);
  }
});

function traduz(msg: string) {
  if (/already been registered|already registered|exists/i.test(msg)) return 'Já existe uma conta com este e-mail.';
  return msg;
}
