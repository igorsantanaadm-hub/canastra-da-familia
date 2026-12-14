import test from 'node:test';
import assert from 'node:assert/strict';
import { individualStats, teamStats, generalStats, headToHead } from '../app/js/stats.js';

const people = ['igor', 'gi', 'andre', 'iza', 'sandra', 'lais'].map((id) => ({ id, name: id, active: true }));
let n = 0;
function M(a, b, sa, sb, type, winner, extra = {}) {
  n += 1;
  return { id: `m${n}`, mode: a.length === 2 ? 'duplas' : 'trios', team_a: a, team_b: b, score_a: sa, score_b: sb, target: 3000,
    status: 'finalizada', result_type: type, winner, forfeit_team: null, ended_at: new Date(Date.UTC(2026, 0, n)).toISOString(), deleted: false, ...extra };
}
const matches = [
  M(['igor', 'gi'], ['andre', 'iza'], 3100, 2000, 'normal', 'A'),
  M(['igor', 'gi'], ['andre', 'iza'], 3200, 1000, 'normal', 'A'),
  M(['gi', 'igor'], ['sandra', 'lais'], 1500, 1500, 'extraordinario', null),
  M(['igor', 'gi'], ['andre', 'iza'], 900, 1200, 'desistencia', 'B', { forfeit_team: 'A' }),
  M(['igor', 'andre', 'lais'], ['gi', 'iza', 'sandra'], 3050, 100, 'normal', 'A'),
  M(['igor', 'gi'], ['andre', 'iza'], 5000, 0, 'normal', 'A', { deleted: true }), // excluída: ignorada
  { ...M(['igor', 'gi'], ['andre', 'iza'], 100, 0, null, null), status: 'em_andamento', ended_at: null }, // ignorada
];

test('ranking individual', () => {
  const ind = new Map(individualStats(matches, people).map((r) => [r.id, r]));
  const igor = ind.get('igor');
  assert.equal(igor.games, 5);
  assert.equal(igor.wins, 3);
  assert.equal(igor.losses, 1);
  assert.equal(igor.draws, 1);
  assert.equal(igor.normalWins, 3);
  assert.equal(igor.forfeitWins, 0);
  assert.equal(igor.forfeitLosses, 1);
  assert.equal(igor.extraordinary, 1);
  assert.equal(igor.points, 3100 + 3200 + 1500 + 900 + 3050);
  assert.equal(igor.best, 3200);
  assert.equal(igor.bestStreak, 2);
  assert.equal(igor.streak, 1); // última partida: vitória
  assert.equal(Math.round(igor.winRate * 10) / 10, 60); // 3/5
  assert.equal(igor.performance, 70); // (3 + 0.5)/5
  const andre = ind.get('andre');
  assert.equal(andre.forfeitWins, 1);
  assert.equal(andre.wins, 2);
});

test('ranking de duplas ignora ordem dos nomes', () => {
  const t = teamStats(matches, 'duplas').find((r) => r.ids.join() === 'gi,igor');
  assert.equal(t.games, 4);
  assert.equal(t.wins, 2);
  assert.equal(t.draws, 1);
  assert.equal(t.losses, 1);
  assert.equal(teamStats(matches, 'trios').length, 2);
});

test('estatísticas gerais', () => {
  const g = generalStats(matches, people, { minTeamGames: 3 });
  assert.equal(g.total, 5);
  assert.equal(g.draws, 1);
  assert.equal(g.forfeits, 1);
  assert.equal(g.normal, 3);
  assert.equal(g.wins, 4);
  assert.equal(g.highest.score, 3200);
  assert.equal(g.mostWins.id, 'igor');
  assert.ok(g.bestTeam);
  assert.equal(g.decided, 4);
  assert.equal(g.avgPoints, 17550 / 10); // pontos de todas as equipes / (partidas × 2)
  assert.deepEqual(g.bestDupla.ids, ['gi', 'igor']);
  assert.equal(g.bestTrio, null); // nenhum trio com 3 partidas
  const g1 = generalStats(matches, people, { minTeamGames: 1 });
  assert.equal(g1.bestTrio.mode, 'trios');
  assert.equal(g1.bestDupla.mode, 'duplas');
});

test('estatísticas gerais sem partidas', () => {
  const g = generalStats([], people);
  assert.equal(g.avgPoints, 0);
  assert.equal(g.bestDupla, null);
  assert.equal(g.bestTrio, null);
});

test('confronto direto', () => {
  const r = headToHead(matches, ['igor'], ['andre']);
  assert.equal(r.games, 3);
  assert.equal(r.xWins, 2);
  assert.equal(r.yWins, 1);
  const t = headToHead(matches, ['gi', 'igor'], ['andre', 'iza']);
  assert.equal(t.games, 3);
});
