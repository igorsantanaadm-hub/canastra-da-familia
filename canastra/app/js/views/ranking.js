// Ranking individual e de duplas/trios.
import { h, icon, avatar, emptyState } from '../ui.js';
import { state, liveMatches, participant } from '../store.js';
import { individualStats, teamStats, SORTS } from '../stats.js';
import { fmtPct, fmtNum, plural } from '../format.js';
import { fmtInt } from '../rules.js';
import { exportRankingCsv, printRanking } from '../export.js';
import { teamRow } from '../components.js';

const ui = { tab: 'individual', sort: 'wins', minGames: 0 };

const SORT_LABEL = {
  wins: 'Vitórias', winRate: '% de vitórias', performance: 'Aproveitamento',
  points: 'Pontos acumulados', avgPoints: 'Média de pontos', games: 'Partidas',
};

export function rankingRows(tab = ui.tab, sort = ui.sort, minGames = ui.minGames) {
  const matches = liveMatches();
  let rows = tab === 'individual'
    ? individualStats(matches, state.participants).filter((r) => r.games > 0 || r.participant.active)
    : teamStats(matches, tab);
  rows = rows.filter((r) => r.games >= minGames).sort(SORTS[sort]);
  return rows;
}

export function rowName(r) {
  return r.participant ? r.participant.name : r.ids.map((id) => participant(id).name).sort((a, b) => a.localeCompare(b, 'pt-BR')).join(' & ');
}

export function render() {
  const rows = rankingRows();
  const root = h('div.view.ranking');
  const rerender = () => root.replaceWith(render());

  const tabs = h('div.tabs', { role: 'tablist' }, [['individual', 'Individual'], ['duplas', 'Duplas'], ['trios', 'Trios']].map(([k, l]) =>
    h(`button.tab${ui.tab === k ? '.active' : ''}`, { type: 'button', role: 'tab', 'aria-selected': String(ui.tab === k), onclick: () => { ui.tab = k; rerender(); } }, l)));

  const controls = h('div.controls',
    h('label.field.inline', h('span', 'Ordenar por'), h('select', { onchange: (e) => { ui.sort = e.target.value; rerender(); } },
      Object.entries(SORT_LABEL).map(([k, l]) => h('option', { value: k, selected: ui.sort === k }, l)))),
    h('label.field.inline', h('span', 'Mínimo de partidas'), h('select', { onchange: (e) => { ui.minGames = Number(e.target.value); rerender(); } },
      [0, 1, 3, 5, 10].map((n) => h('option', { value: n, selected: ui.minGames === n }, n === 0 ? 'Todas' : `${n}+`)))));

  const medal = (i) => (i < 3 ? h(`span.pos.pos-${i + 1}`, i + 1) : h('span.pos', i + 1));

  const card = (r, i) => h('article.rank-card',
    h('div.rank-head', medal(i),
      r.participant ? avatar(r.participant, 'md') : teamRow(r.ids, 'sm'),
      h('div.rank-name', h('strong', rowName(r)), h('span.muted.small', `${plural(r.games, 'partida', 'partidas')} · ${fmtInt(r.wins)}V ${fmtInt(r.losses)}D ${fmtInt(r.draws)}E`)),
      h('div.rank-main', h('span.big', sortValue(r)), h('span.muted.small', SORT_LABEL[ui.sort]))),
    h('div.rank-metrics',
      metric('% vitórias', fmtPct(r.winRate)),
      metric('Aproveitamento', fmtPct(r.performance)),
      metric('Pontos', fmtInt(r.points)),
      metric('Média', fmtNum(r.avgPoints)),
      r.participant ? [
        metric('Maior pontuação', r.best === null ? '—' : fmtInt(r.best)),
        metric('Sequência', `${r.streak} (máx. ${r.bestStreak})`),
        metric('Vitórias normais', fmtInt(r.normalWins)),
        metric('Por desistência', fmtInt(r.forfeitWins)),
        metric('Extraordinárias', fmtInt(r.extraordinary)),
      ] : [metric('Empates', fmtInt(r.draws)), metric('Desistências (V/D)', `${r.forfeitWins}/${r.forfeitLosses}`)]));

  root.append(
    h('div.page-head', h('div', h('h1', 'Ranking'), h('p.muted', 'Classificação da família')),
      h('div.head-right',
        h('button.icon-btn', { type: 'button', title: 'Exportar CSV', 'aria-label': 'Exportar ranking em CSV', onclick: () => exportRankingCsv(rows, ui.tab) }, icon('download')),
        h('button.icon-btn', { type: 'button', title: 'Relatório PDF', 'aria-label': 'Relatório PDF do ranking', onclick: () => printRanking(rows, ui.tab, SORT_LABEL[ui.sort]) }, icon('printer')))),
    tabs, controls,
    rows.length ? h('div.list', rows.map(card)) : emptyState('Ainda não há partidas suficientes para este ranking.'),
    h('p.muted.small.legend', '% de vitórias = V ÷ (V + D + E) × 100 · Aproveitamento = (V + E × 0,5) ÷ partidas × 100'));
  return root;

  function sortValue(r) {
    switch (ui.sort) {
      case 'winRate': return fmtPct(r.winRate);
      case 'performance': return fmtPct(r.performance);
      case 'points': return fmtInt(r.points);
      case 'avgPoints': return fmtNum(r.avgPoints);
      case 'games': return fmtInt(r.games);
      default: return fmtInt(r.wins);
    }
  }
}

function metric(label, value) {
  return h('div.metric', h('span.metric-label', label), h('span.metric-value', value));
}
