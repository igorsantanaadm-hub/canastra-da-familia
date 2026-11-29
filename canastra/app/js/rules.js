// Regras de negócio das partidas (compartilhadas por telas, sincronização e testes).

export const DEFAULT_TARGET = 3000;
export const TEAM_SIZE = { duplas: 2, trios: 3 };
export const SCORE_MIN = -100000;
export const SCORE_MAX = 100000;

export const RESULT_LABEL = {
  normal: 'Vitória normal',
  extraordinario: 'Encerramento extraordinário',
  desistencia: 'Vitória por desistência',
};

/** Situação exibida ao usuário. */
export function situationOf(m) {
  if (m.deleted) return 'excluida';
  if (m.status !== 'finalizada') return 'em_andamento';
  if (m.result_type === 'extraordinario' && !m.winner) return 'empate';
  return m.result_type;
}

export const SITUATION_LABEL = {
  em_andamento: 'Em andamento',
  normal: 'Vitória normal',
  extraordinario: 'Encerramento extraordinário',
  desistencia: 'Vitória por desistência',
  empate: 'Empate',
  excluida: 'Excluída',
};

export function isFinished(m) {
  return m && m.status === 'finalizada' && !m.deleted;
}

export function teamKey(ids) {
  return [...ids].sort().join('|');
}

export function toInt(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? Math.trunc(v) : NaN;
  const s = String(v ?? '').trim().replace(/\./g, '').replace(',', '.');
  if (s === '' || s === '-') return 0;
  if (!/^-?\d+$/.test(s)) return NaN;
  return parseInt(s, 10);
}

/** Valida a composição das equipes. Retorna lista de erros (vazia = ok). */
export function validateTeams(mode, teamA, teamB, participantsById, { allowInactive = false } = {}) {
  const errors = [];
  const size = TEAM_SIZE[mode];
  if (!size) return ['Modalidade inválida.'];
  if (!Array.isArray(teamA) || teamA.length !== size) errors.push(`A Equipe A precisa de ${size} participantes.`);
  if (!Array.isArray(teamB) || teamB.length !== size) errors.push(`A Equipe B precisa de ${size} participantes.`);
  const all = [...(teamA || []), ...(teamB || [])];
  if (new Set(all).size !== all.length) errors.push('Um participante não pode estar nas duas equipes nem repetido.');
  if (participantsById) {
    for (const id of all) {
      const p = participantsById.get(id);
      if (!p) errors.push('Participante não encontrado.');
      else if (!p.active && !allowInactive) errors.push(`${p.name} está desativado(a).`);
    }
  }
  return errors;
}

export function validateScores(a, b) {
  const errors = [];
  for (const [label, v] of [['Equipe A', a], ['Equipe B', b]]) {
    if (!Number.isInteger(v)) errors.push(`Pontuação da ${label} inválida.`);
    else if (v < SCORE_MIN || v > SCORE_MAX) errors.push(`Pontuação da ${label} fora do limite.`);
  }
  return errors;
}

/** Quais formas de encerramento estão disponíveis para o placar atual. */
export function availableEndings(m) {
  const a = m.score_a, b = m.score_b, t = m.target || DEFAULT_TARGET;
  const reached = Math.max(a, b) >= t;
  return {
    normal: reached && a !== b,
    extraordinario: !reached && a !== b,
    empate: a === b,
    desistencia: true,
  };
}

/**
 * Calcula os campos de resultado para um encerramento.
 * kind: 'normal' | 'extraordinario' | 'empate' | 'desistencia'
 */
export function computeResult(m, kind, { forfeitTeam = null, reason = null } = {}) {
  const a = m.score_a, b = m.score_b;
  const t = m.target || DEFAULT_TARGET;
  const higher = a > b ? 'A' : b > a ? 'B' : null;
  const res = { status: 'finalizada', forfeit_team: null, end_reason: reason ? String(reason).trim().slice(0, 500) || null : null };
  switch (kind) {
    case 'normal':
      if (Math.max(a, b) < t) throw new Error(`Nenhuma equipe atingiu ${fmtInt(t)} pontos.`);
      if (!higher) throw new Error('Placar empatado: use "Encerrar com empate".');
      return { ...res, result_type: 'normal', winner: higher };
    case 'extraordinario':
      if (Math.max(a, b) >= t && higher) throw new Error('A meta foi atingida: encerre como vitória normal.');
      return { ...res, result_type: 'extraordinario', winner: higher };
    case 'empate':
      if (higher) throw new Error('O empate só é possível com pontuações iguais.');
      return { ...res, result_type: 'extraordinario', winner: null };
    case 'desistencia':
      if (forfeitTeam !== 'A' && forfeitTeam !== 'B') throw new Error('Informe qual equipe desistiu.');
      return { ...res, result_type: 'desistencia', forfeit_team: forfeitTeam, winner: forfeitTeam === 'A' ? 'B' : 'A' };
    default:
      throw new Error('Tipo de encerramento inválido.');
  }
}

/** Espelha a restrição result_consistency do banco. Retorna lista de erros. */
export function validateMatch(m, participantsById, opts) {
  const errors = [
    ...validateTeams(m.mode, m.team_a, m.team_b, participantsById, opts),
    ...validateScores(m.score_a, m.score_b),
  ];
  const t = m.target;
  if (!Number.isInteger(t) || t < 100 || t > 100000) errors.push('Meta de pontos inválida.');
  if (m.status === 'em_andamento') {
    if (m.result_type || m.winner || m.forfeit_team || m.ended_at) errors.push('Partida em andamento não pode ter resultado.');
  } else if (m.status === 'finalizada') {
    if (!m.ended_at) errors.push('Data de término obrigatória.');
    const a = m.score_a, b = m.score_b;
    const higher = a > b ? 'A' : b > a ? 'B' : null;
    if (m.result_type === 'normal') {
      if (m.forfeit_team || !higher || Math.max(a, b) < t || m.winner !== higher) errors.push('Vitória normal exige que a equipe vencedora atinja a meta com mais pontos.');
    } else if (m.result_type === 'extraordinario') {
      if (m.forfeit_team || (Math.max(a, b) >= t && higher) || m.winner !== higher) errors.push('Encerramento extraordinário inconsistente com o placar.');
    } else if (m.result_type === 'desistencia') {
      if (!m.forfeit_team || !m.winner || m.winner === m.forfeit_team) errors.push('Desistência exige a equipe desistente e a vencedora.');
    } else errors.push('Tipo de resultado inválido.');
  } else errors.push('Situação inválida.');
  return errors;
}

export function newMatch({ id, mode, teamA, teamB, target = DEFAULT_TARGET, userId, userName }) {
  const now = new Date().toISOString();
  return {
    id, mode, team_a: [...teamA], team_b: [...teamB],
    score_a: 0, score_b: 0, target,
    status: 'em_andamento', result_type: null, winner: null, forfeit_team: null, end_reason: null,
    started_at: now, ended_at: null, deleted: false, delete_reason: null,
    created_by: userId, created_by_name: userName || null, created_at: now,
    updated_by: userId, updated_by_name: userName || null, updated_at: now, version: 0,
  };
}

/** Campos que o aparelho pode enviar ao servidor. */
export const WRITABLE_FIELDS = [
  'mode', 'team_a', 'team_b', 'score_a', 'score_b', 'target', 'status', 'result_type',
  'winner', 'forfeit_team', 'end_reason', 'started_at', 'ended_at', 'deleted', 'delete_reason',
];

export function pickWritable(m) {
  const o = {};
  for (const k of WRITABLE_FIELDS) o[k] = m[k] ?? null;
  o.deleted = !!m.deleted;
  return o;
}

export function sameContent(a, b) {
  const x = pickWritable(a), y = pickWritable(b);
  return WRITABLE_FIELDS.every((k) => {
    if (k === 'started_at' || k === 'ended_at') return (x[k] ? Date.parse(x[k]) : null) === (y[k] ? Date.parse(y[k]) : null);
    return JSON.stringify(x[k]) === JSON.stringify(y[k]);
  });
}

export function fmtInt(n) {
  return Number(n || 0).toLocaleString('pt-BR');
}
