// Acesso ao Supabase (somente chave pública "anon"; a segurança é feita pelo RLS).
import { CONFIG } from './config.js';
import { WRITABLE_FIELDS } from './rules.js';

let client = null;

export function isConfigured() {
  return /^https:\/\/.+/.test(CONFIG.SUPABASE_URL || '') && (CONFIG.SUPABASE_ANON_KEY || '').length > 20;
}

export function sb() {
  if (!client) {
    if (!isConfigured()) throw new Error('Supabase não configurado.');
    client = window.supabase.createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_ANON_KEY, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'implicit', storageKey: 'canastra-auth' },
    });
  }
  return client;
}

export class RemoteError extends Error {
  constructor(message, { code = null, network = false, status = null } = {}) {
    super(message);
    this.code = code;
    this.network = network;
    this.status = status;
  }
}

export function isNetworkError(err) {
  if (!err) return false;
  if (err.network) return true;
  const msg = String(err.message || err).toLowerCase();
  return msg.includes('failed to fetch') || msg.includes('networkerror') || msg.includes('network request failed')
    || msg.includes('load failed') || msg.includes('fetch failed') || msg.includes('timeout');
}

function check({ data, error, status }) {
  if (error) {
    const network = isNetworkError(error) || status === 0;
    throw new RemoteError(translate(error), { code: error.code || null, network, status });
  }
  return data;
}

function translate(error) {
  const m = error.message || String(error);
  if (error.code === '42501' || /row-level security/i.test(m)) return 'Sem permissão para esta operação.';
  if (error.code === '23505') return 'Registro duplicado.';
  if (error.code === '23514') return 'Dados inconsistentes rejeitados pelo servidor.';
  if (isNetworkError(error)) return 'Sem conexão com o servidor.';
  return m;
}

const MATCH_COLUMNS = '*';
const PAGE = 1000;

export async function fetchProfile(userId) {
  return check(await sb().from('profiles').select('*').eq('id', userId).maybeSingle());
}

export async function fetchParticipants() {
  return check(await sb().from('participants').select('*').order('name'));
}

/** Todas as partidas alteradas a partir de `sinceIso` (inclusive), paginadas. */
export async function fetchMatchesSince(sinceIso) {
  const out = [];
  for (let from = 0; ; from += PAGE) {
    let q = sb().from('matches').select(MATCH_COLUMNS).order('updated_at').order('id').range(from, from + PAGE - 1);
    if (sinceIso) q = q.gte('updated_at', sinceIso);
    const rows = check(await q);
    out.push(...rows);
    if (rows.length < PAGE) break;
  }
  return out;
}

export async function fetchMatch(id) {
  return check(await sb().from('matches').select(MATCH_COLUMNS).eq('id', id).maybeSingle());
}

export async function insertMatch(rec) {
  const row = { id: rec.id, created_by: rec.created_by };
  for (const k of WRITABLE_FIELDS) row[k] = rec[k] ?? null;
  row.deleted = !!rec.deleted;
  return check(await sb().from('matches').insert(row).select(MATCH_COLUMNS).single());
}

/** Atualiza somente se a versão no servidor for `baseVersion`. Retorna a linha ou null. */
export async function updateMatch(id, fields, baseVersion) {
  const rows = check(await sb().from('matches').update(fields).eq('id', id).eq('version', baseVersion).select(MATCH_COLUMNS));
  return rows[0] || null;
}

export async function insertMatchesRaw(rows) {
  return check(await sb().from('matches').upsert(rows, { onConflict: 'id', ignoreDuplicates: true }).select('id'));
}

export async function reportConflict(matchId, localData, serverData) {
  return check(await sb().from('sync_conflicts').insert({ match_id: matchId, local_data: localData, server_data: serverData }));
}

export async function fetchConflicts() {
  return check(await sb().from('sync_conflicts').select('*').eq('resolved', false).order('created_at', { ascending: false }));
}

export async function resolveConflict(id, userId) {
  return check(await sb().from('sync_conflicts').update({ resolved: true, resolved_by: userId, resolved_at: new Date().toISOString() }).eq('id', id));
}

export async function fetchAudit(entity, entityId) {
  return check(await sb().from('audit_log').select('*').eq('entity', entity).eq('entity_id', entityId).order('changed_at', { ascending: false }));
}

export async function saveParticipant(p) {
  const row = { name: p.name.trim(), active: p.active !== false, photo_url: p.photo_url || null };
  if (p.id) return check(await sb().from('participants').update(row).eq('id', p.id).select().single());
  return check(await sb().from('participants').insert(row).select().single());
}

export async function upsertParticipants(rows) {
  return check(await sb().from('participants').upsert(rows, { onConflict: 'id' }).select('id'));
}

export async function fetchProfiles() {
  return check(await sb().from('profiles').select('*').order('created_at'));
}

export async function updateProfile(id, fields) {
  return check(await sb().from('profiles').update(fields).eq('id', id).select().single());
}

async function rpcJson(fn, args) {
  const { data, error } = await sb().rpc(fn, args);
  if (error) {
    if (/could not find the function|PGRST202/i.test(`${error.message} ${error.code}`)) throw new RemoteError('O cadastro com código ainda não foi configurado no Supabase (supabase/cadastro.sql).');
    throw new RemoteError(error.message, { network: isNetworkError(error) });
  }
  return data;
}

/** Cadastro próprio: nomes ainda sem conta (exige o código da família). */
export async function listUnlinked(code) {
  const r = await rpcJson('list_unlinked_participants', { p_code: code });
  if (!r?.ok) throw new RemoteError(r?.error || 'Código da família incorreto.');
  return r.people || [];
}

export async function joinFamily(code, participantId, newName) {
  const r = await rpcJson('join_family', { p_code: code, p_participant_id: participantId || null, p_new_name: newName || null });
  if (!r?.ok) throw new RemoteError(r?.error || 'Não foi possível entrar na família.');
}

export const setFamilyCode = (code) => rpcJson('set_family_code', { p_code: code });
export const familyCodeInfo = () => rpcJson('family_code_info', {});

/** Chama a Edge Function opcional de administração de contas. */
export async function adminUsers(action, payload) {
  const { data, error } = await sb().functions.invoke('admin-users', { body: { action, ...payload } });
  if (error) {
    let msg = error.message || 'Falha na função de administração.';
    try {
      const body = await error.context?.json?.();
      if (body?.error) msg = body.error;
    } catch { /* ignore */ }
    if (/not found|404|Failed to send/i.test(msg)) msg = 'A função "admin-users" não está publicada no Supabase. Veja o guia de configuração ou crie a conta pelo painel do Supabase.';
    throw new RemoteError(msg, { network: isNetworkError(error) });
  }
  if (data?.error) throw new RemoteError(data.error);
  return data;
}
