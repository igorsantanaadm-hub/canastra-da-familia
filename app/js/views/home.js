import { h, icon, emptyState, sectionTitle } from '../ui.js';
import { state, liveMatches } from '../store.js';
import { matchCard, statTile } from '../components.js';
import { individualStats } from '../stats.js';
import { greeting, firstName, plural } from '../format.js';
import { fmtInt, isFinished } from '../rules.js';

export function render() {
  const matches = liveMatches();
  const finished = matches.filter(isFinished);
  const ongoing = matches.filter((m) => m.status === 'em_andamento');
  const me = state.me;
  const mine = me ? individualStats(finished, [me]).find((r) => r.id === me.id) : null;
  const name = me ? firstName(me.name) : (state.user?.email || '').split('@')[0];

  return h('div.view.home',
    h('section.hero',
      h('div.hero-text', h('p.hero-greet', `${greeting()},`), h('h1', `${name}!`))),
    h('div.stat-grid',
      statTile('Partidas da família', fmtInt(finished.length)),
      me ? statTile('Suas partidas', fmtInt(mine?.games || 0), mine?.games
        ? h('span.vde', { 'aria-label': `${plural(mine.wins, 'vitória', 'vitórias')}, ${plural(mine.losses, 'derrota', 'derrotas')}, ${plural(mine.draws, 'empate', 'empates')}` },
          h('span.vde-w', `${fmtInt(mine.wins)}V`), ' · ', h('span.vde-l', `${fmtInt(mine.losses)}D`), ' · ', h('span.vde-d', `${fmtInt(mine.draws)}E`))
        : 'Nenhuma partida ainda')
        : statTile('Vitórias registradas', fmtInt(finished.filter((m) => m.winner).length))),
    h('a.btn.btn-primary.btn-xl.btn-block.new-match-btn', { href: '#/nova' }, icon('plus'), 'Nova partida'),
    ongoing.length ? [
      sectionTitle('Em andamento'),
      h('div.list', ongoing.map((m) => matchCard(m, { onClick: () => { location.hash = `#/placar/${m.id}`; } }))),
    ] : null,
    sectionTitle('Últimas partidas', h('a.link', { href: '#/partidas' }, 'Ver todas')),
    finished.length ? h('div.list', finished.slice(0, 4).map((m) => matchCard(m)))
      : emptyState('Nenhuma partida registrada ainda. Que tal começar agora?'),
    h('div.shortcuts',
      h('a.shortcut', { href: '#/ranking' }, icon('trophy'), h('span', 'Ranking')),
      h('a.shortcut', { href: '#/estatisticas' }, icon('chart'), h('span', 'Estatísticas')),
      h('a.shortcut', { href: '#/estatisticas/confrontos' }, icon('swords'), h('span', 'Confrontos'))));
}
