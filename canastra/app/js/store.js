// Estado central do aplicativo + orquestração da sincronização.
import * as db from './db.js';
import * as sync from './sync.js';
import * as remote from './remote.js';

const listeners = new Set();
export const state = {
  user: null, // { id, email }
  profile: null, // linha de profiles
  me: null, // participante vinculado
  participants: [],
  participantsById: new Map(),
  matches: [], // visão mesclada (servidor + alterações locais)
  queue: [],
  online: navigator.onLine,
  syncing: false,
  lastSyncAt: null,
  lastError: null,
  sessionOnline: false, // há sessão válida para falar com o servidor
};

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
function emit() {
  for (const fn of listeners) {
    try { fn(state); } catch (e) { console.error(e); }
  }
}

export const isAdmin = () => state.profile?.role === 'admin' && state.profile?.active;
export const participant = (id) => state.participantsById.get(id) || { id, name: 'Desconhecido', active: false };
export const activeParticipants = () => state.participants.filter((p) => p.active);
export const matchById = (id) => state.matches.find((m) => m.id === id);
export const queueEntry = (id) => state.queue.find((q) => q.id === id);
/** Partidas válidas (não excluídas) para estatísticas e listas. */
export const liveMatches = () => state.matches.filter((m) => !m.deleted);

export async function reload() {
  const [participants, mirror, queue] = await Promise.all([db.getAll('participants'), db.getAll('matches'), db.getAll('queue')]);
  participants.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  state.participants = participants;
  state.participantsById = new Map(participants.map((p) => [p.id, p]));
  const byId = new Map(mirror.map((m) => [m.id, m]));
  for (const q of queue) byId.set(q.id, { ...q.record, _local: q.state, _localError: q.error });
  state.matches = [...byId.values()].sort((a, b) => Date.parse(b.ended_at || b.started_at) - Date.parse(a.ended_at || a.started_at));
  state.queue = queue;
  state.me = state.profile?.participant_id ? state.participantsById.get(state.profile.participant_id) || null : null;
  state.lastSyncAt = await db.meta.get('lastSyncAt');
  emit();
}

/** Status mostrado no indicador do topo. */
export function syncStatus() {
  const pending = state.queue.length;
  const bad = state.queue.filter((q) => q.state === sync.STATE.ERROR || q.state === sync.STATE.CONFLICT).length;
  if (!state.online) return { key: 'offline', label: pending ? `Offline · ${pending} aguardando` : 'Offline', pending };
  if (state.syncing) return { key: 'syncing', label: 'Sincronizando…', pending };
  if (bad) return { key: 'error', label: 'Erro de sincronização', pending };
  if (pending) return { key: 'pending', label: `Aguardando sincronização (${pending})`, pending };
  if (state.lastError) return { key: 'error', label: 'Erro de sincronização', pending };
  return { key: 'ok', label: 'Sincronizado', pending };
}

// ---------------------------------------------------------------------
// Partidas (sempre gravadas primeiro no aparelho)
// ---------------------------------------------------------------------

export async function saveMatch(record, { immediate = true } = {}) {
  const clean = { ...record };
  delete clean._local;
  delete clean._localError;
  clean.updated_at = new Date().toISOString();
  clean.updated_by = state.user?.id || clean.updated_by;
  clean.updated_by_name = state.me?.name || clean.updated_by_name;
  await sync.enqueue(clean);
  await reload();
  if (immediate) scheduleSync(300);
  else scheduleSync(2500);
}

// ---------------------------------------------------------------------
// Sincronização
// ---------------------------------------------------------------------

let timer = null;
let running = null;
let again = false;

export function scheduleSync(delay = 0) {
  clearTimeout(timer);
  timer = setTimeout(() => runSync(), delay);
}

export async function runSync({ full = false, includeErrors = false } = {}) {
  if (!state.user || !remote.isConfigured()) return;
  if (running) { again = true; return running; }
  running = (async () => {
    state.syncing = true;
    emit();
    try {
      if (!navigator.onLine) throw Object.assign(new Error('offline'), { network: true });
      // Confirma a sessão (renova o token se necessário).
      const { data } = await remote.sb().auth.getSession();
      if (!data.session) throw Object.assign(new Error('Sessão expirada. Entre novamente quando estiver online.'), { auth: true });
      state.sessionOnline = true;
      // Perfil atualizado (pode ter sido desativado)
      const profile = await remote.fetchProfile(state.user.id);
      if (profile) {
        state.profile = profile;
        await db.meta.set('profile', profile);
      }
      if (!profile || !profile.active) throw Object.assign(new Error('Sua conta está desativada ou ainda não foi liberada pelo administrador.'), { inactive: true });
      const res = await sync.push(remote, state.user.id, { includeErrors });
      if (res.offline) throw Object.assign(new Error('offline'), { network: true });
      await sync.pull(remote, { full });
      const now = new Date().toISOString();
      await db.meta.set('lastSyncAt', now);
      state.lastError = null;
      state.online = true;
    } catch (err) {
      if (err.network || remote.isNetworkError(err)) {
        state.online = false;
        state.lastError = null;
      } else {
        state.lastError = err.message || String(err);
        console.warn('Sync:', err);
      }
      if (err.inactive) state.inactive = true;
    } finally {
      state.syncing = false;
      await reload();
      running = null;
      if (again) { again = false; scheduleSync(200); }
    }
  })();
  return running;
}

let started = false;
export function startAutoSync() {
  if (started) return;
  started = true;
  window.addEventListener('online', () => { state.online = true; emit(); scheduleSync(500); });
  window.addEventListener('offline', () => { state.online = false; emit(); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') scheduleSync(300); });
  // Verificação periódica: envia pendências e busca partidas dos outros familiares.
  setInterval(() => {
    if (document.visibilityState !== 'visible') return;
    if (state.queue.length || Date.now() - Date.parse(state.lastSyncAt || 0) > 60_000) runSync();
  }, 20_000);
}

