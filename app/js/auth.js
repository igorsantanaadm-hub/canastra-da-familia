// Autenticação (Supabase Auth) com suporte a sessão offline previamente estabelecida.
import { sb, fetchProfile, isNetworkError } from './remote.js';
import * as db from './db.js';
import { state } from './store.js';

const STORAGE_KEY = 'canastra-auth';

function storedSession() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const s = raw ? JSON.parse(raw) : null;
    return s?.user?.id ? s : null;
  } catch {
    return null;
  }
}

/** Detecta links de convite/recuperação de senha antes do Supabase limpar a URL. */
export function detectAuthLinkType() {
  const h = location.hash + '&' + location.search;
  if (/type=recovery/.test(h)) return 'recovery';
  if (/type=invite/.test(h) || /type=signup/.test(h)) return 'invite';
  if (/error_description=/.test(h)) {
    const m = h.match(/error_description=([^&]+)/);
    return { error: decodeURIComponent(m[1].replace(/\+/g, ' ')) };
  }
  return null;
}

/**
 * Restaura a sessão. Online: valida com o servidor. Offline: usa a sessão salva
 * no aparelho e o perfil em cache (nunca permite um novo login sem internet).
 */
export async function restoreSession() {
  let session = null;
  try {
    const { data } = await sb().auth.getSession();
    session = data.session;
  } catch (e) {
    if (!isNetworkError(e)) console.warn(e);
  }
  if (!session && !navigator.onLine) {
    const s = storedSession();
    if (s) session = { user: s.user, offline: true };
  }
  if (!session) return null;
  await adoptUser(session.user);
  return session;
}

async function adoptUser(user) {
  const cachedUser = await db.meta.get('userId');
  if (cachedUser && cachedUser !== user.id) {
    // Outra conta neste aparelho: limpa espelhos (a fila é preservada até a saída explícita).
    await db.clear('matches');
    await db.meta.set('lastPull', null);
    await db.meta.set('profile', null);
  }
  await db.meta.set('userId', user.id);
  state.user = { id: user.id, email: user.email };
  let profile = await db.meta.get('profile');
  if (navigator.onLine) {
    try {
      const p = await fetchProfile(user.id);
      if (p) profile = p;
      await db.meta.set('profile', profile || null);
    } catch (e) {
      if (!isNetworkError(e)) console.warn(e);
    }
  }
  state.profile = profile || null;
}

export async function login(email, password) {
  if (!navigator.onLine) throw new Error('É preciso estar conectado à internet para entrar pela primeira vez.');
  const { data, error } = await sb().auth.signInWithPassword({ email: email.trim(), password });
  if (error) {
    if (/invalid login/i.test(error.message)) throw new Error('E-mail ou senha incorretos.');
    if (/email not confirmed/i.test(error.message)) throw new Error('E-mail ainda não confirmado.');
    throw new Error(error.message);
  }
  await adoptUser(data.user);
  return data;
}

/** Cadastro próprio (precisa do "Allow new users to sign up" ligado no Supabase). */
export async function signUp(email, password) {
  if (!navigator.onLine) throw new Error('É preciso estar conectado à internet para criar a conta.');
  if (!password || password.length < 8) throw new Error('A senha deve ter pelo menos 8 caracteres.');
  const { data, error } = await sb().auth.signUp({
    email: email.trim(), password,
    options: { emailRedirectTo: location.origin + location.pathname },
  });
  if (error) {
    if (/signups not allowed|signup is disabled/i.test(error.message)) throw new Error('O cadastro está desativado. Peça ao administrador para criar sua conta.');
    if (/already registered|already exists/i.test(error.message)) throw new Error('Este e-mail já tem conta. Use "Entrar" ou "Esqueci minha senha".');
    if (/password/i.test(error.message)) throw new Error('Senha fraca: use pelo menos 8 caracteres, misturando letras e números.');
    throw new Error(error.message);
  }
  if (data.session) await adoptUser(data.user);
  // Sem sessão = o Supabase exige confirmação por e-mail.
  return { needsConfirmation: !data.session };
}

export async function requestPasswordReset(email) {
  if (!navigator.onLine) throw new Error('A recuperação de senha exige conexão com a internet.');
  const redirectTo = location.origin + location.pathname;
  const { error } = await sb().auth.resetPasswordForEmail(email.trim(), { redirectTo });
  if (error) throw new Error(error.message);
}

export async function setNewPassword(password) {
  if (!navigator.onLine) throw new Error('Conecte-se à internet para alterar a senha.');
  if (!password || password.length < 8) throw new Error('A senha deve ter pelo menos 8 caracteres.');
  const { error } = await sb().auth.updateUser({ password });
  if (error) throw new Error(error.message);
}

export async function logout() {
  try { await sb().auth.signOut({ scope: 'local' }); } catch { /* offline: limpa localmente */ }
  localStorage.removeItem(STORAGE_KEY);
  await db.wipe();
  state.user = null;
  state.profile = null;
}
