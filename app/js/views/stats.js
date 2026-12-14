// Estatísticas gerais, gráficos e histórico de confrontos.
import { h, icon, avatar, emptyState } from '../ui.js';
import { state, liveMatches, participant } from '../store.js';
import { generalStats, individualStats, headToHead, SORTS } from '../stats.js';
import { statTile, barList, matchCard, teamNames, teamRow } from '../components.js';
import { fmtPct, fmtNum, monthKey, monthLabel, dayKey } from '../format.js';
import { fmtInt, isFinished, teamKey } from '../rules.js';
import { printStats } from '../export.js';

const h2h = { kind: 'pessoas', x: '', y: '', tx: '', ty: '' };

export function render({ tab } = {}) {
  const current = tab === 'confrontos' ? 'confrontos' : 'geral';
  const tabs = h('div.tabs', { role: 'tablist' },
    h(`a.tab${current === 'geral' ? '.active' : ''}`, { href: '#/estatisticas', role: 'tab' }, 'Visão geral'),
    h(`a.tab${current === 'confrontos' ? '.active' : ''}`, { href: '#/estatisticas/confrontos', role: 'tab' }, 'Confrontos'));
  return h('div.view.stats',
    h('div.page-head', h('div', h('h1', 'Estatísticas'), h('p.muted', 'Números de todas as partidas finalizadas')),
      h('div.head-right', h('button.icon-btn', { type: 'button', title: 'Relatório PDF', 'aria-label': 'Relatório PDF', onclick: () => printStats() }, icon('printer')))),
    tabs,
    current === 'geral' ? general() : confrontos());
}

function general() {
  const matches = liveMatches();
  const g = generalStats(matches, state.participants);
  if (!g.total) return emptyState('As estatísticas aparecem após a primeira partida finalizada.');
  const ind = individualStats(matches, state.participants).filter((r) => r.games > 0);

  const winsChart = [...ind].sort(SORTS.wins).slice(0, 10).map((r) => ({ label: r.participant.name, value: r.wins, lead: avatar(r.participant, 'xs') }));
  const perfChart = [...ind].filter((r) => r.games >= 3).sort(SORTS.performance).slice(0, 10)
    .map((r) => ({ label: r.participant.name, value: r.performance, lead: avatar(r.participant, 'xs') }));

  // Partidas por mês (últimos 6 meses)
  const months = [];
  const now = new Date();
  for (let i = 5; i >= 0; i -= 1) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 15));
    months.push(monthKey(d.toISOString()));
  }
  const counts = new Map(months.map((k) => [k, 0]));
  for (const m of matches.filter(isFinished)) {
    const k = monthKey(m.ended_at);
    if (counts.has(k)) counts.set(k, counts.get(k) + 1);
  }
  const maxMonth = Math.max(1, ...counts.values());

  const hi = g.highest;
  return h('div.stack-lg',
    h('div.stat-grid.stat-grid-4',
      statTile('Partidas', fmtInt(g.total), `${fmtInt(g.duplas)} duplas · ${fmtInt(g.trios)} trios`),
      statTile('Com vencedor', fmtInt(g.decided), `${fmtInt(g.normal)} normais`),
      statTile('Empates', fmtInt(g.draws)),
      statTile('Desistências', fmtInt(g.forfeits), 'contadas à parte'),
      statTile('Encerramentos extraordinários', fmtInt(g.extraordinary), 'inclui empates'),
      statTile('Pontuação média', fmtNum(g.avgPoints), 'por equipe em cada partida')),
    h('div.highlight-grid',
      highlight('trophy', 'Mais vitórias', g.mostWins ? [avatar(g.mostWins.participant, 'sm'), h('strong', g.mostWins.participant.name)] : '—', g.mostWins ? `${fmtInt(g.mostWins.wins)} vitórias` : ''),
      highlight('chart', 'Maior pontuação', hi ? h('strong', fmtInt(hi.score)) : '—', hi ? `${teamNames(hi.side === 'A' ? hi.match.team_a : hi.match.team_b, { short: true })} · ${monthLabel(dayKey(hi.match.ended_at).slice(0, 7))}` : ''),
      highlight('refresh', 'Maior sequência de vitórias', g.longestStreak ? [avatar(g.longestStreak.participant, 'sm'), h('strong', g.longestStreak.participant.name)] : '—', g.longestStreak ? `${g.longestStreak.streak} seguidas` : ''),
      bestTeamHighlight('Melhor dupla (mín. 3 partidas)', g.bestDupla, 'Ainda sem duplas com 3 partidas'),
      bestTeamHighlight('Melhor trio (mín. 3 partidas)', g.bestTrio, 'Ainda sem trios com 3 partidas')),
    h('section.card', h('h2', 'Vitórias por participante'), barList(winsChart)),
    perfChart.length ? h('section.card', h('h2', 'Aproveitamento (mín. 3 partidas)'), barList(perfChart, { format: fmtPct, max: 100 })) : null,
    h('section.card', h('h2', 'Partidas por mês'),
      h('div.col-chart', { role: 'img', 'aria-label': `Partidas por mês: ${months.map((k) => `${monthLabel(k)} ${counts.get(k)}`).join(', ')}` },
        months.map((k) => h('div.col', { title: `${monthLabel(k)}: ${counts.get(k)} partida(s)` },
          h('span.col-value', counts.get(k) || ''),
          h('span.col-bar', { style: { height: `${(counts.get(k) / maxMonth) * 100}%` } }),
          h('span.col-label', monthLabel(k)))))));
}

function bestTeamHighlight(label, t, emptyText) {
  return highlight('users', label, t ? [teamRow(t.ids, 'xs'), h('strong', teamNames(t.ids, { short: true }))] : '—',
    t ? `${fmtPct(t.performance)} de aproveitamento em ${t.games}` : emptyText);
}

function highlight(ic, label, value, sub) {
  return h('div.highlight', icon(ic, 'icon-gold'), h('span.hl-label', label), h('span.hl-value', value), sub ? h('span.hl-sub', sub) : null);
}

function confrontos() {
  const matches = liveMatches();
  const root = h('div.stack-lg');
  const rerender = () => root.replaceWith(confrontos());
  const people = state.participants;

  const kindTabs = h('div.segmented',
    ['pessoas', 'equipes'].map((k) => h(`button${h2h.kind === k ? '.active' : ''}`, { type: 'button', onclick: () => { h2h.kind = k; rerender(); } }, k === 'pessoas' ? 'Participantes' : 'Duplas e trios')));

  let gx = [], gy = [], selects;
  if (h2h.kind === 'pessoas') {
    const sel = (key, label) => h('label.field', h('span', label), h('select', { onchange: (e) => { h2h[key] = e.target.value; rerender(); } },
      h('option', { value: '' }, 'Selecione…'),
      people.map((p) => h('option', { value: p.id, selected: h2h[key] === p.id, disabled: (key === 'x' ? h2h.y : h2h.x) === p.id }, p.name))));
    selects = h('div.two-col', sel('x', 'Participante'), sel('y', 'Adversário'));
    gx = h2h.x ? [h2h.x] : [];
    gy = h2h.y ? [h2h.y] : [];
  } else {
    const teams = new Map();
    for (const m of matches.filter(isFinished)) for (const t of [m.team_a, m.team_b]) teams.set(teamKey(t), [...t].sort());
    const opts = [...teams.entries()].map(([k, ids]) => [k, teamNames(ids, { short: true })]).sort((a, b) => a[1].localeCompare(b[1], 'pt-BR'));
    const sel = (key, label) => h('label.field', h('span', label), h('select', { onchange: (e) => { h2h[key] = e.target.value; rerender(); } },
      h('option', { value: '' }, 'Selecione…'), opts.map(([k, l]) => h('option', { value: k, selected: h2h[key] === k }, l))));
    selects = h('div.two-col', sel('tx', 'Equipe'), sel('ty', 'Adversária'));
    gx = h2h.tx ? h2h.tx.split('|') : [];
    gy = h2h.ty ? h2h.ty.split('|') : [];
    if (gx.some((id) => gy.includes(id))) gy = [];
  }

  let result = null;
  if (gx.length && gy.length) {
    const r = headToHead(matches, gx, gy);
    const nx = gx.map((id) => participant(id).name).join(' & ');
    const ny = gy.map((id) => participant(id).name).join(' & ');
    result = r.games ? [
      h('div.h2h-score',
        h('div.h2h-side', h('span.h2h-name', nx), h('span.h2h-num', fmtInt(r.xWins))),
        h('div.h2h-mid', h('span', `${fmtInt(r.draws)} empate(s)`), h('span.muted.small', `${fmtInt(r.games)} confronto(s)`)),
        h('div.h2h-side', h('span.h2h-name', ny), h('span.h2h-num', fmtInt(r.yWins)))),
      h('p.muted.small.center', `Pontos somados: ${fmtInt(r.xPoints)} × ${fmtInt(r.yPoints)}`),
      h('div.list', r.list.map(({ match }) => matchCard(match)))]
      : h('p.notice', 'Esses adversários ainda não se enfrentaram.');
  }

  root.append(kindTabs, selects, ...[].concat(result || h('p.muted', 'Escolha os dois lados para ver o histórico de confrontos.')));
  return root;
}
