// Histórico de partidas com filtros.
import { h, icon, emptyState } from '../ui.js';
import { state, liveMatches, participant, isAdmin } from '../store.js';
import { matchCard, teamNames } from '../components.js';
import { situationOf, SITUATION_LABEL, teamKey } from '../rules.js';
import { dayKey } from '../format.js';
import { exportMatchesCsv, printMatches } from '../export.js';

const filters = { from: '', to: '', participant: '', team: '', winner: '', situation: '', showDeleted: false };

export function applyFilters(matches, f = filters) {
  return matches.filter((m) => {
    const sit = situationOf(m);
    if (!f.showDeleted && m.deleted) return false;
    const day = dayKey(m.ended_at || m.started_at);
    if (f.from && day < f.from) return false;
    if (f.to && day > f.to) return false;
    if (f.participant && !m.team_a.includes(f.participant) && !m.team_b.includes(f.participant)) return false;
    if (f.team && teamKey(m.team_a) !== f.team && teamKey(m.team_b) !== f.team) return false;
    if (f.winner) {
      if (f.winner === 'empate') { if (sit !== 'empate') return false; } else {
        const wt = m.winner === 'A' ? m.team_a : m.winner === 'B' ? m.team_b : [];
        if (m.status !== 'finalizada' || !wt.includes(f.winner)) return false;
      }
    }
    if (f.situation && sit !== f.situation) return false;
    return true;
  });
}

function teamOptions(matches) {
  const seen = new Map();
  for (const m of matches) for (const t of [m.team_a, m.team_b]) {
    const k = teamKey(t);
    if (!seen.has(k)) seen.set(k, { k, label: teamNames([...t].sort((a, b) => participant(a).name.localeCompare(participant(b).name)), { short: true }), size: t.length });
  }
  return [...seen.values()].sort((a, b) => a.size - b.size || a.label.localeCompare(b.label, 'pt-BR'));
}

export function render() {
  const all = state.matches;
  const list = applyFilters(all);
  const active = Object.entries(filters).filter(([k, v]) => v && k !== 'showDeleted').length;

  const sel = (key, label, options) => h('label.field', h('span', label),
    h('select', { onchange: (e) => { filters[key] = e.target.value; rerender(); } },
      h('option', { value: '' }, 'Todos'),
      options.map(([v, l]) => h('option', { value: v, selected: filters[key] === v }, l))));
  const date = (key, label) => h('label.field', h('span', label),
    h('input', { type: 'date', value: filters[key], onchange: (e) => { filters[key] = e.target.value; rerender(); } }));

  const people = [...state.participants].map((p) => [p.id, p.active ? p.name : `${p.name} (inativo)`]);
  const panel = h('details.filters', { open: active > 0 },
    h('summary', icon('filter'), `Filtros${active ? ` (${active})` : ''}`),
    h('div.filter-grid',
      date('from', 'De'), date('to', 'Até'),
      sel('participant', 'Participante', people),
      sel('team', 'Dupla ou trio', teamOptions(all.filter((m) => !m.deleted)).map((t) => [t.k, t.label])),
      sel('winner', 'Vencedor', [['empate', 'Empate'], ...people]),
      sel('situation', 'Situação', Object.entries(SITUATION_LABEL).filter(([k]) => k !== 'excluida' || isAdmin())),
      isAdmin() ? h('label.check', h('input', { type: 'checkbox', checked: filters.showDeleted, onchange: (e) => { filters.showDeleted = e.target.checked; rerender(); } }), 'Mostrar excluídas') : null),
    active ? h('button.btn.btn-link', { type: 'button', onclick: () => { Object.assign(filters, { from: '', to: '', participant: '', team: '', winner: '', situation: '' }); rerender(); } }, 'Limpar filtros') : null);

  const root = h('div.view.matches',
    h('div.page-head', h('div', h('h1', 'Partidas'), h('p.muted', `${list.length} partida(s)`)),
      h('div.head-right',
        h('button.icon-btn', { type: 'button', title: 'Exportar CSV', 'aria-label': 'Exportar CSV', onclick: () => exportMatchesCsv(list) }, icon('download')),
        h('button.icon-btn', { type: 'button', title: 'Relatório PDF', 'aria-label': 'Relatório PDF', onclick: () => printMatches(list, filters) }, icon('printer')))),
    panel,
    list.length ? h('div.list', list.map((m) => matchCard(m))) : emptyState(all.length ? 'Nenhuma partida com esses filtros.' : 'Nenhuma partida registrada ainda.'));

  function rerender() { root.replaceWith(render()); }
  return root;
}
