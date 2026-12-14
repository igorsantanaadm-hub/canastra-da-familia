// Cálculo de rankings e estatísticas a partir das partidas finalizadas.
import { isFinished, teamKey } from './rules.js';

const pct = (num, den) => (den > 0 ? (num / den) * 100 : 0);

export function finishedSorted(matches) {
  return matches
    .filter(isFinished)
    .sort((x, y) => Date.parse(x.ended_at) - Date.parse(y.ended_at) || String(x.id).localeCompare(String(y.id)));
}

function blank() {
  return {
    games: 0, wins: 0, losses: 0, draws: 0,
    normalWins: 0, forfeitWins: 0, forfeitLosses: 0, extraordinary: 0,
    points: 0, best: null, streak: 0, bestStreak: 0,
  };
}

function record(s, m, side) {
  const own = side === 'A' ? m.score_a : m.score_b;
  s.games += 1;
  s.points += own;
  s.best = s.best === null ? own : Math.max(s.best, own);
  if (m.result_type === 'extraordinario') s.extraordinary += 1;
  if (!m.winner) {
    s.draws += 1;
    s.streak = 0;
  } else if (m.winner === side) {
    s.wins += 1;
    if (m.result_type === 'normal') s.normalWins += 1;
    if (m.result_type === 'desistencia') s.forfeitWins += 1;
    s.streak += 1;
    s.bestStreak = Math.max(s.bestStreak, s.streak);
  } else {
    s.losses += 1;
    if (m.result_type === 'desistencia') s.forfeitLosses += 1;
    s.streak = 0;
  }
}

function finalize(s) {
  const decided = s.wins + s.losses + s.draws;
  return {
    ...s,
    winRate: pct(s.wins, decided), // Vitórias / (V + D + E) × 100
    performance: pct(s.wins + s.draws * 0.5, s.games), // (V + E×0,5) / Total × 100
    avgPoints: s.games ? s.points / s.games : 0,
  };
}

/** Ranking individual. Retorna um array com uma linha por participante. */
export function individualStats(matches, participants) {
  const map = new Map(participants.map((p) => [p.id, blank()]));
  for (const m of finishedSorted(matches)) {
    for (const [side, team] of [['A', m.team_a], ['B', m.team_b]]) {
      for (const id of team) {
        if (!map.has(id)) map.set(id, blank());
        record(map.get(id), m, side);
      }
    }
  }
  const byId = new Map(participants.map((p) => [p.id, p]));
  return [...map.entries()].map(([id, s]) => ({
    id, participant: byId.get(id) || { id, name: 'Desconhecido', active: false }, ...finalize(s),
  }));
}

/** Ranking de duplas/trios (composição independente da ordem). */
export function teamStats(matches, mode) {
  const map = new Map();
  for (const m of finishedSorted(matches)) {
    if (mode && m.mode !== mode) continue;
    for (const [side, team] of [['A', m.team_a], ['B', m.team_b]]) {
      const key = teamKey(team);
      if (!map.has(key)) map.set(key, { key, ids: [...team].sort(), mode: m.mode, ...blank() });
      record(map.get(key), m, side);
    }
  }
  return [...map.values()].map(finalize);
}

export const SORTS = {
  wins: (a, b) => b.wins - a.wins || b.performance - a.performance || b.games - a.games,
  winRate: (a, b) => b.winRate - a.winRate || b.wins - a.wins || b.games - a.games,
  performance: (a, b) => b.performance - a.performance || b.wins - a.wins || b.games - a.games,
  points: (a, b) => b.points - a.points || b.wins - a.wins,
  avgPoints: (a, b) => b.avgPoints - a.avgPoints || b.games - a.games,
  games: (a, b) => b.games - a.games || b.wins - a.wins,
};

export function generalStats(matches, participants, { minTeamGames = 3 } = {}) {
  const fin = finishedSorted(matches);
  const out = {
    total: fin.length,
    decided: 0, draws: 0, normal: 0, extraordinary: 0, forfeits: 0,
    duplas: 0, trios: 0,
    highest: null, // { score, match, side }
    longestStreak: null, // { participant, streak }
    mostWins: null, // linha de individualStats
    bestTeam: null, // linha de teamStats (qualquer modalidade)
    bestDupla: null, // linha de teamStats (só duplas)
    bestTrio: null, // linha de teamStats (só trios)
    avgPoints: 0, // média de pontos por equipe em cada partida
  };
  let pointsSum = 0;
  for (const m of fin) {
    if (m.winner) out.decided += 1; else out.draws += 1;
    if (m.result_type === 'normal') out.normal += 1;
    if (m.result_type === 'extraordinario') out.extraordinary += 1;
    if (m.result_type === 'desistencia') out.forfeits += 1;
    out[m.mode] += 1;
    for (const side of ['A', 'B']) {
      const score = side === 'A' ? m.score_a : m.score_b;
      pointsSum += score;
      if (!out.highest || score > out.highest.score) out.highest = { score, match: m, side };
    }
  }
  // Total de vitórias = total de derrotas = partidas com vencedor.
  out.wins = out.decided;
  out.losses = out.decided;
  out.avgPoints = fin.length ? pointsSum / (fin.length * 2) : 0;

  const ind = individualStats(fin, participants).filter((r) => r.games > 0);
  if (ind.length) {
    out.mostWins = [...ind].sort(SORTS.wins)[0];
    const s = [...ind].sort((a, b) => b.bestStreak - a.bestStreak || b.wins - a.wins)[0];
    if (s.bestStreak > 0) out.longestStreak = { participant: s.participant, streak: s.bestStreak };
  }
  const teams = teamStats(fin).filter((t) => t.games >= minTeamGames);
  if (teams.length) out.bestTeam = [...teams].sort(SORTS.performance)[0];
  const best = (mode) => teams.filter((t) => t.mode === mode).sort(SORTS.performance)[0] || null;
  out.bestDupla = best('duplas');
  out.bestTrio = best('trios');
  return out;
}

/** Confronto direto entre dois grupos de participantes (1 pessoa ou uma equipe). */
export function headToHead(matches, groupX, groupY) {
  const res = { games: 0, xWins: 0, yWins: 0, draws: 0, xPoints: 0, yPoints: 0, list: [] };
  if (!groupX.length || !groupY.length) return res;
  for (const m of finishedSorted(matches)) {
    let xSide = null;
    if (groupX.every((id) => m.team_a.includes(id)) && groupY.every((id) => m.team_b.includes(id))) xSide = 'A';
    else if (groupX.every((id) => m.team_b.includes(id)) && groupY.every((id) => m.team_a.includes(id))) xSide = 'B';
    if (!xSide) continue;
    const ySide = xSide === 'A' ? 'B' : 'A';
    res.games += 1;
    res.xPoints += xSide === 'A' ? m.score_a : m.score_b;
    res.yPoints += ySide === 'A' ? m.score_a : m.score_b;
    if (!m.winner) res.draws += 1;
    else if (m.winner === xSide) res.xWins += 1;
    else res.yWins += 1;
    res.list.push({ match: m, xSide });
  }
  res.list.reverse();
  return res;
}

/** Partidas por mês (últimos n meses) para o gráfico. */
export function matchesPerMonth(matches, monthKeyOf, n = 6) {
  const counts = new Map();
  for (const m of finishedSorted(matches)) {
    const k = monthKeyOf(m.ended_at);
    counts.set(k, (counts.get(k) || 0) + 1);
  }
  return counts;
}
