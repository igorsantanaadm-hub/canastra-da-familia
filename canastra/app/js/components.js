// Componentes visuais reutilizados entre telas.
import { h, icon, avatar } from './ui.js';
import { participant, syncStatus, state } from './store.js';
import { situationOf, SITUATION_LABEL, fmtInt } from './rules.js';
import { fmtDateTime, firstName } from './format.js';
import { STATE } from './sync.js';

export function situationBadge(m) {
  const s = situationOf(m);
  return h(`span.badge.badge-${s}`, SITUATION_LABEL[s]);
}

export function localBadge(m) {
  if (!m._local) return null;
  const map = {
    [STATE.PENDING]: ['pending', 'Aguardando sincronização'],
    [STATE.SYNCING]: ['syncing', 'Sincronizando'],
    [STATE.ERROR]: ['error', 'Erro de sincronização'],
    [STATE.CONFLICT]: ['error', 'Conflito'],
  };
  const [cls, label] = map[m._local] || ['pending', 'Pendente'];
  return h(`span.badge.badge-sync-${cls}`, icon(cls === 'error' ? 'alert' : 'cloud'), label);
}

export function teamNames(ids, { short = false } = {}) {
  return ids.map((id) => (short ? firstName(participant(id).name) : participant(id).name)).join(' & ');
}

export function teamRow(ids, size = 'sm') {
  return h('span.team-row', ids.map((id) => avatar(participant(id), size)));
}

/** Cartão compacto de partida para listas. */
export function matchCard(m, { onClick } = {}) {
  const sides = ['A', 'B'].map((side) => {
    const ids = side === 'A' ? m.team_a : m.team_b;
    const score = side === 'A' ? m.score_a : m.score_b;
    const won = m.status === 'finalizada' && m.winner === side;
    const gaveUp = m.forfeit_team === side;
    return h(`div.mc-side${won ? '.won' : ''}`,
      h('div.mc-team', teamRow(ids), h('span.mc-names', teamNames(ids, { short: true }))),
      h('div.mc-score', won ? icon('trophy', 'icon-gold') : null, gaveUp ? h('span.mc-tag', 'desistiu') : null, fmtInt(score)));
  });
  return h('button.match-card', { type: 'button', onclick: onClick || (() => { location.hash = `#/partida/${m.id}`; }) },
    h('div.mc-head',
      h('span.mc-date', icon('clock'), fmtDateTime(m.ended_at || m.started_at)),
      h('span.mc-badges', localBadge(m), situationBadge(m))),
    sides[0], sides[1],
    h('div.mc-foot', h('span', m.mode === 'duplas' ? 'Duplas' : 'Trios'), h('span', `Registrado por ${m.created_by_name || '—'}`)));
}

export function syncIndicator() {
  const s = syncStatus();
  const ic = { offline: 'cloudOff', syncing: 'sync', error: 'alert', pending: 'cloud', ok: 'check' }[s.key];
  return h(`a.sync-indicator.sync-${s.key}`, { href: '#/sincronizacao', title: s.label, 'aria-label': `Status: ${s.label}` },
    h('span.sync-dot'), icon(ic, s.key === 'syncing' ? 'spin' : ''), h('span.sync-label', s.label));
}

export function connectionLabel() {
  return state.online ? 'Online' : 'Offline';
}

export function statTile(label, value, sub) {
  return h('div.stat-tile', h('span.stat-label', label), h('span.stat-value', value), sub ? h('span.stat-sub', sub) : null);
}

/** Barra horizontal simples (gráficos sem bibliotecas). */
export function barList(rows, { format = (v) => fmtInt(v), max } = {}) {
  const top = max ?? Math.max(1, ...rows.map((r) => r.value));
  return h('div.bar-list', rows.map((r) => h('div.bar-row', { title: `${r.label}: ${format(r.value)}` },
    h('span.bar-label', r.lead || null, h('span', r.label)),
    h('span.bar-track', h('span.bar-fill', { style: { width: `${Math.max(2, (r.value / top) * 100)}%` } })),
    h('span.bar-value', format(r.value)))));
}

export function participantChip(p, { selected = false, disabled = false, onClick, note } = {}) {
  return h(`button.chip${selected ? '.selected' : ''}`, { type: 'button', disabled, 'aria-pressed': String(selected), onclick: onClick },
    avatar(p, 'sm'), h('span.chip-name', p.name), note ? h('span.chip-note', note) : null,
    selected ? icon('check', 'chip-check') : null);
}
