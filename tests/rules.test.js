import test from 'node:test';
import assert from 'node:assert/strict';
import { computeResult, availableEndings, validateMatch, validateTeams, situationOf, toInt, teamKey, newMatch } from '../app/js/rules.js';

const P = Object.fromEntries(['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((k) => [k, { id: k, name: k.toUpperCase(), active: k !== 'g' }]));
const pmap = new Map(Object.entries(P));
const base = (o = {}) => ({ ...newMatch({ id: 'm1', mode: 'duplas', teamA: ['a', 'b'], teamB: ['c', 'd'], userId: 'u' }), ...o });

test('validação de equipes', () => {
  assert.deepEqual(validateTeams('duplas', ['a', 'b'], ['c', 'd'], pmap), []);
  assert.ok(validateTeams('duplas', ['a', 'b'], ['a', 'd'], pmap).length, 'mesma pessoa nas duas equipes');
  assert.ok(validateTeams('trios', ['a', 'b'], ['c', 'd'], pmap).length, 'trio com 2');
  assert.deepEqual(validateTeams('trios', ['a', 'b', 'e'], ['c', 'd', 'f'], pmap), []);
  assert.ok(validateTeams('duplas', ['a', 'g'], ['c', 'd'], pmap).length, 'participante desativado');
  assert.deepEqual(validateTeams('duplas', ['a', 'g'], ['c', 'd'], pmap, { allowInactive: true }), []);
});

test('vitória normal', () => {
  const m = base({ score_a: 3050, score_b: 2900 });
  assert.equal(availableEndings(m).normal, true);
  assert.equal(availableEndings(m).extraordinario, false);
  const r = computeResult(m, 'normal');
  assert.equal(r.winner, 'A');
  assert.equal(r.result_type, 'normal');
  assert.deepEqual(validateMatch({ ...m, ...r, ended_at: new Date().toISOString() }, pmap), []);
  assert.throws(() => computeResult(base({ score_a: 2000, score_b: 100 }), 'normal'));
  // Equipe B pode vencer mesmo com A também passando da meta
  assert.equal(computeResult(base({ score_a: 3010, score_b: 3200 }), 'normal').winner, 'B');
});

test('encerramento extraordinário e empate', () => {
  const m = base({ score_a: 1200, score_b: 1500 });
  const r = computeResult(m, 'extraordinario', { reason: ' Acabou o tempo ' });
  assert.equal(r.winner, 'B');
  assert.equal(r.end_reason, 'Acabou o tempo');
  assert.equal(situationOf({ ...m, ...r }), 'extraordinario');
  const eq = base({ score_a: 1500, score_b: 1500 });
  assert.equal(availableEndings(eq).empate, true);
  const d = computeResult(eq, 'empate');
  assert.equal(d.winner, null);
  assert.equal(situationOf({ ...eq, ...d }), 'empate');
  assert.throws(() => computeResult(m, 'empate'));
  assert.throws(() => computeResult(base({ score_a: 3100, score_b: 10 }), 'extraordinario'));
});

test('desistência preserva placar e dá vitória à outra equipe', () => {
  const m = base({ score_a: 2500, score_b: 800 });
  const r = computeResult(m, 'desistencia', { forfeitTeam: 'A' });
  assert.equal(r.winner, 'B');
  assert.equal(r.forfeit_team, 'A');
  assert.equal(situationOf({ ...m, ...r }), 'desistencia');
  assert.deepEqual(validateMatch({ ...m, ...r, ended_at: new Date().toISOString() }, pmap), []);
  assert.throws(() => computeResult(m, 'desistencia'));
});

test('validateMatch rejeita resultados incoerentes', () => {
  const bad = base({ status: 'finalizada', result_type: 'normal', winner: 'A', score_a: 1000, score_b: 10, ended_at: new Date().toISOString() });
  assert.ok(validateMatch(bad, pmap).length);
  const bad2 = base({ status: 'finalizada', result_type: 'extraordinario', winner: 'A', score_a: 10, score_b: 1000, ended_at: new Date().toISOString() });
  assert.ok(validateMatch(bad2, pmap).length);
});

test('utilitários', () => {
  assert.equal(toInt('3.050'), 3050);
  assert.equal(toInt('-120'), -120);
  assert.equal(toInt(''), 0);
  assert.ok(Number.isNaN(toInt('abc')));
  assert.equal(teamKey(['b', 'a']), teamKey(['a', 'b']));
});
