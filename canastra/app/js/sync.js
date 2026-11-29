// Fila de sincronização offline → Supabase.
//
// Garantias:
//  * O registro local só sai da fila depois que o servidor confirma a gravação.
//  * O id da partida é gerado no aparelho: reenvios nunca duplicam partidas.
//  * Atualizações usam controle de versão otimista (coluna "version"). Se a
//    partida mudou no servidor desde a última leitura, a alteração local NÃO
//    sobrescreve: vira "conflito" e é comunicada ao administrador.
import * as db from './db.js';
import { pickWritable, sameContent } from './rules.js';

export const STATE = { PENDING: 'pendente', SYNCING: 'sincronizando', ERROR: 'erro', CONFLICT: 'conflito' };
const MAX_AUTO_ATTEMPTS = 5;

/** Coloca (ou atualiza) uma partida na fila. */
export async function enqueue(record) {
  const mirror = await db.get('matches', record.id);
  return db.update('queue', record.id, (cur) => ({
    id: record.id,
    record: { ...record },
    base_version: cur ? cur.base_version : mirror ? mirror.version : null,
    rev: (cur?.rev || 0) + 1,
    state: cur?.state === STATE.CONFLICT ? STATE.CONFLICT : STATE.PENDING,
    error: cur?.state === STATE.CONFLICT ? cur.error : null,
    server: cur?.server || null,
    attempts: 0,
    queued_at: cur?.queued_at || new Date().toISOString(),
    changed_at: new Date().toISOString(),
  }));
}

export const listQueue = () => db.getAll('queue');

export async function discard(id) {
  await db.del('queue', id);
}

/** Admin decide manter a versão local: passa a usar a versão atual do servidor como base. */
export async function keepLocal(id) {
  return db.update('queue', id, (cur) => {
    if (!cur) return undefined;
    return { ...cur, base_version: cur.server ? cur.server.version : cur.base_version, state: STATE.PENDING, error: null, server: null, attempts: 0 };
  });
}

export async function retry(id) {
  return db.update('queue', id, (cur) => (cur ? { ...cur, state: cur.state === STATE.CONFLICT ? cur.state : STATE.PENDING, attempts: 0 } : undefined));
}

async function setEntry(id, rev, patch, { onlyIfSameRev = false } = {}) {
  return db.update('queue', id, (cur) => {
    if (!cur) return undefined;
    if (onlyIfSameRev && cur.rev !== rev) return undefined;
    return { ...cur, ...patch };
  });
}

async function succeed(entry, row) {
  await db.put('matches', row);
  await db.update('queue', entry.id, (cur) => {
    if (!cur) return undefined;
    if (cur.rev === entry.rev) return null; // confirmado: remove da fila
    // Houve nova alteração local durante o envio: continua pendente sobre a nova versão.
    return { ...cur, base_version: row.version, state: cur.state === STATE.SYNCING ? STATE.PENDING : cur.state, error: null };
  });
}

async function conflict(entry, server, remote) {
  if (server) await db.put('matches', server);
  await setEntry(entry.id, entry.rev, {
    state: STATE.CONFLICT,
    server: server || null,
    error: server
      ? `A partida foi alterada no servidor por ${server.updated_by_name || 'outra pessoa'}. Sua versão foi mantida neste aparelho.`
      : 'A partida não existe mais no servidor ou não está acessível.',
  });
  try {
    await remote.reportConflict(entry.id, entry.record, server || null);
  } catch { /* o aviso ao admin é melhor-esforço; o conflito segue visível localmente */ }
}

async function processEntry(entry, remote, userId) {
  const rec = entry.record;
  let base = entry.base_version;
  if (base === null || base === undefined) {
    try {
      const row = await remote.insertMatch({ ...rec, created_by: rec.created_by || userId });
      return succeed(entry, row);
    } catch (err) {
      if (err.code !== '23505') throw err;
      // Já existe: provavelmente um envio anterior chegou mas a resposta se perdeu.
      const server = await remote.fetchMatch(rec.id);
      if (server && sameContent(server, rec)) return succeed(entry, server);
      if (server && server.created_by === userId && server.version === 1) base = 1;
      else return conflict(entry, server, remote);
    }
  }
  const row = await remote.updateMatch(rec.id, pickWritable(rec), base);
  if (row) return succeed(entry, row);
  const server = await remote.fetchMatch(rec.id);
  if (server && sameContent(server, rec)) return succeed(entry, server);
  if (!server || server.version !== base) return conflict(entry, server, remote);
  // Mesma versão, mas o servidor recusou: falta de permissão (ex.: partida já finalizada).
  const e = new Error('O servidor recusou a alteração (sem permissão para alterar esta partida).');
  e.permanent = true;
  throw e;
}

/**
 * Envia a fila. Retorna { sent, errors, conflicts, offline }.
 * Interrompe ao detectar falta de conexão (o restante fica para depois).
 */
export async function push(remote, userId, { includeErrors = false } = {}) {
  const res = { sent: 0, errors: 0, conflicts: 0, offline: false };
  const entries = (await listQueue()).sort((a, b) => String(a.queued_at).localeCompare(String(b.queued_at)));
  for (const e of entries) {
    if (e.state === STATE.CONFLICT) { res.conflicts += 1; continue; }
    if (e.state === STATE.ERROR && !includeErrors && e.attempts >= MAX_AUTO_ATTEMPTS) { res.errors += 1; continue; }
    await setEntry(e.id, e.rev, { state: STATE.SYNCING });
    try {
      await processEntry(e, remote, userId);
      const after = await db.get('queue', e.id);
      if (after?.state === STATE.CONFLICT) res.conflicts += 1;
      else res.sent += 1;
    } catch (err) {
      if (err.network) {
        await setEntry(e.id, e.rev, { state: STATE.PENDING, error: 'Aguardando conexão.' });
        res.offline = true;
        break;
      }
      await setEntry(e.id, e.rev, { state: STATE.ERROR, error: err.message || String(err), attempts: (e.attempts || 0) + 1 });
      res.errors += 1;
    }
  }
  // Entradas que mudaram enquanto estavam sendo enviadas podem ter ficado "sincronizando".
  for (const e of await listQueue()) {
    if (e.state === STATE.SYNCING) await setEntry(e.id, e.rev, { state: STATE.PENDING });
  }
  return res;
}

/** Baixa participantes e partidas alteradas desde a última sincronização. */
export async function pull(remote, { full = false } = {}) {
  const participants = await remote.fetchParticipants();
  await db.putMany('participants', participants);
  const last = full ? null : await db.meta.get('lastPull');
  // Pequena sobreposição para não perder linhas gravadas em transações concorrentes.
  const since = last ? new Date(Date.parse(last) - 5 * 60 * 1000).toISOString() : null;
  const rows = await remote.fetchMatchesSince(since);
  if (full) await db.clear('matches');
  await db.putMany('matches', rows);
  let max = last;
  for (const r of rows) if (!max || Date.parse(r.updated_at) > Date.parse(max)) max = r.updated_at;
  if (max) await db.meta.set('lastPull', max);
  return { participants: participants.length, matches: rows.length };
}
