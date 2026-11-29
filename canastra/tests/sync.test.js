// Testa a fila offline contra um "servidor" em memória que imita o Supabase
// (versão otimista, ids únicos, falhas de rede).
import 'fake-indexeddb/auto';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as db from '../app/js/db.js';
import * as sync from '../app/js/sync.js';
import { newMatch, computeResult } from '../app/js/rules.js';

function fakeServer() {
  const rows = new Map();
  let clock = Date.parse('2026-01-01T00:00:00Z');
  const s = {
    online: true, rows, conflicts: [], loseInsertResponse: false,
    netCheck() { if (!s.online) { const e = new Error('Failed to fetch'); e.network = true; throw e; } },
    stamp(r) { clock += 1000; r.updated_at = new Date(clock).toISOString(); return r; },
    async insertMatch(rec) {
      s.netCheck();
      if (rows.has(rec.id)) { const e = new Error('dup'); e.code = '23505'; throw e; }
      const row = s.stamp({ ...rec, version: 1 });
      rows.set(rec.id, row);
      if (s.loseInsertResponse) { s.loseInsertResponse = false; const e = new Error('Failed to fetch'); e.network = true; throw e; }
      return { ...row };
    },
    async updateMatch(id, fields, base) {
      s.netCheck();
      const cur = rows.get(id);
      if (!cur || cur.version !== base) return null;
      const row = s.stamp({ ...cur, ...fields, version: cur.version + 1 });
      rows.set(id, row);
      return { ...row };
    },
    async fetchMatch(id) { s.netCheck(); const r = rows.get(id); return r ? { ...r } : null; },
    async reportConflict(id, local, server) { s.conflicts.push({ id, local, server }); },
    async fetchParticipants() { s.netCheck(); return []; },
    async fetchMatchesSince(since) { s.netCheck(); return [...rows.values()].filter((r) => !since || r.updated_at >= since).map((r) => ({ ...r })); },
  };
  return s;
}

const mk = (id) => newMatch({ id, mode: 'duplas', teamA: ['a', 'b'], teamB: ['c', 'd'], userId: 'u1', userName: 'Igor' });

test.beforeEach(async () => { await db.wipe(); });

test('registro offline fica na fila e sincroniza quando a conexão volta', async () => {
  const srv = fakeServer();
  srv.online = false;
  const m = mk('11111111-1111-1111-1111-111111111111');
  await sync.enqueue(m);
  m.score_a = 3100; m.score_b = 1800;
  Object.assign(m, computeResult(m, 'normal'), { ended_at: new Date().toISOString() });
  await sync.enqueue(m);
  let res = await sync.push(srv, 'u1');
  assert.equal(res.offline, true);
  let q = await sync.listQueue();
  assert.equal(q.length, 1, 'registro local não pode ser apagado sem confirmação');
  assert.equal(q[0].state, 'pendente');
  assert.equal(srv.rows.size, 0);

  srv.online = true;
  res = await sync.push(srv, 'u1');
  assert.equal(res.sent, 1);
  q = await sync.listQueue();
  assert.equal(q.length, 0);
  assert.equal(srv.rows.get(m.id).winner, 'A');
  assert.equal((await db.get('matches', m.id)).version, 1);
});

test('resposta perdida no envio não duplica a partida', async () => {
  const srv = fakeServer();
  const m = mk('22222222-2222-2222-2222-222222222222');
  await sync.enqueue(m);
  srv.loseInsertResponse = true;
  let res = await sync.push(srv, 'u1');
  assert.equal(res.offline, true);
  assert.equal((await sync.listQueue()).length, 1);
  res = await sync.push(srv, 'u1');
  assert.equal(res.sent, 1);
  assert.equal(srv.rows.size, 1);
  assert.equal((await sync.listQueue()).length, 0);
});

test('alteração após inserção perdida continua como atualização', async () => {
  const srv = fakeServer();
  const m = mk('33333333-3333-3333-3333-333333333333');
  await sync.enqueue(m);
  srv.loseInsertResponse = true;
  await sync.push(srv, 'u1');
  m.score_a = 500;
  await sync.enqueue(m);
  await sync.push(srv, 'u1');
  assert.equal(srv.rows.get(m.id).score_a, 500);
  assert.equal(srv.rows.get(m.id).version, 2);
  assert.equal((await sync.listQueue()).length, 0);
});

test('conflito de edição não sobrescreve e é informado', async () => {
  const srv = fakeServer();
  const m = mk('44444444-4444-4444-4444-444444444444');
  await sync.enqueue(m);
  await sync.push(srv, 'u1');
  // Outro aparelho (admin) altera no servidor
  await srv.updateMatch(m.id, { score_a: 999 }, 1);
  // Este aparelho altera com base na versão 1
  await sync.enqueue({ ...m, score_a: 111 });
  const res = await sync.push(srv, 'u1');
  assert.equal(res.conflicts, 1);
  assert.equal(srv.rows.get(m.id).score_a, 999, 'servidor não pode ser sobrescrito');
  const [q] = await sync.listQueue();
  assert.equal(q.state, 'conflito');
  assert.equal(q.record.score_a, 111, 'versão local preservada');
  assert.equal(srv.conflicts.length, 1, 'conflito reportado ao administrador');
  // Admin decide manter a versão local
  await sync.keepLocal(m.id);
  await sync.push(srv, 'u1');
  assert.equal(srv.rows.get(m.id).score_a, 111);
  assert.equal((await sync.listQueue()).length, 0);
});

test('pull traz partidas de outros familiares', async () => {
  const srv = fakeServer();
  await srv.insertMatch({ ...mk('55555555-5555-5555-5555-555555555555'), created_by: 'u2' });
  const r = await sync.pull(srv);
  assert.equal(r.matches, 1);
  assert.equal((await db.getAll('matches')).length, 1);
  assert.ok(await db.meta.get('lastPull'));
});
