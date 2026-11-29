// Fluxo de nova partida: modalidade → Equipe A → Equipe B → conferência → iniciar.
import { h, icon, toast, avatar, fill } from '../ui.js';
import { state, activeParticipants, saveMatch } from '../store.js';
import { participantChip } from '../components.js';
import { renderBoard } from './scoreboard.js';
import { TEAM_SIZE, DEFAULT_TARGET, validateTeams, newMatch, toInt, fmtInt } from '../rules.js';

export const live = false;

export function render() {
  const s = { step: 1, mode: null, a: [], b: [], target: DEFAULT_TARGET };
  const root = h('div.view.new-match');

  const steps = ['Modalidade', 'Equipe A', 'Equipe B', 'Resultado'];
  const progress = () => h('ol.steps', steps.map((label, i) => h(`li${i + 1 === s.step ? '.current' : i + 1 < s.step ? '.done' : ''}`, h('span.step-n', i + 1), h('span.step-l', label))));

  const header = (title, sub) => h('div.page-head',
    h('button.icon-btn', { type: 'button', 'aria-label': 'Voltar', onclick: back }, icon('back')),
    h('div', h('h1', title), sub ? h('p.muted', sub) : null));

  function back() {
    if (s.step === 1) { history.length > 1 ? history.back() : (location.hash = '#/inicio'); return; }
    s.step -= 1;
    draw();
  }

  function stepMode() {
    const opt = (mode, title, desc) => h(`button.mode-card${s.mode === mode ? '.selected' : ''}`, {
      type: 'button',
      onclick: () => {
        if (s.mode !== mode) { s.a = []; s.b = []; }
        s.mode = mode; s.step = 2; draw();
      },
    }, h('span.mode-icon', mode === 'duplas' ? '2×2' : '3×3'), h('strong', title), h('span.muted', desc));
    return [header('Nova partida', 'Escolha a modalidade'), progress(),
      h('div.mode-grid', opt('duplas', 'Duplas', '2 contra 2'), opt('trios', 'Trios', '3 contra 3'))];
  }

  function stepTeam(team) {
    const size = TEAM_SIZE[s.mode];
    const sel = team === 'A' ? s.a : s.b;
    const other = team === 'A' ? s.b : s.a;
    const people = activeParticipants();
    const full = sel.length >= size;
    const chips = people.map((p) => {
      const inOther = other.includes(p.id);
      const selected = sel.includes(p.id);
      return participantChip(p, {
        selected,
        disabled: inOther || (!selected && full),
        note: inOther ? `Equipe ${team === 'A' ? 'B' : 'A'}` : null,
        onClick: () => {
          if (selected) sel.splice(sel.indexOf(p.id), 1);
          else if (sel.length < size) sel.push(p.id);
          draw();
        },
      });
    });
    const next = h('button.btn.btn-primary.btn-lg.btn-block', {
      type: 'button', disabled: sel.length !== size,
      onclick: () => { s.step += 1; draw(); },
    }, sel.length === size ? 'Continuar' : `Selecione ${size - sel.length} participante(s)`);
    return [header(`Equipe ${team}`, `Selecione ${size} participantes`), progress(),
      h(`div.team-pick.team-${team.toLowerCase()}`, h('span.team-label', `Equipe ${team}`), h('span.count', `${sel.length}/${size}`)),
      people.length < size * 2 ? h('p.notice.notice-warn', 'Não há participantes ativos suficientes para esta modalidade.') : null,
      h('div.chip-grid', chips), h('div.sticky-actions', next)];
  }

  function stepReview() {
    const pmap = state.participantsById;
    const errors = validateTeams(s.mode, s.a, s.b, pmap);
    const target = h('input.input-lg', { type: 'text', inputmode: 'numeric', value: String(s.target), 'aria-label': 'Meta de pontos' });
    const err = h('p.form-error', errors.join(' '));
    const teamBox = (team, ids) => h(`div.review-team.team-${team.toLowerCase()}`,
      h('h3', `Equipe ${team}`),
      h('ul', ids.map((id) => h('li', avatar(pmap.get(id), 'sm'), pmap.get(id)?.name))));
    const build = () => {
      const t = toInt(target.value);
      if (!Number.isInteger(t) || t < 100 || t > 100000) { err.textContent = 'Meta de pontos inválida.'; return null; }
      s.target = t;
      return newMatch({
        id: crypto.randomUUID(), mode: s.mode, teamA: s.a, teamB: s.b, target: t,
        userId: state.user.id, userName: state.me?.name || state.user.email,
      });
    };
    // Padrão: registrar o resultado final de uma vez (nada é salvo até confirmar).
    const start = h('button.btn.btn-primary.btn-xl.btn-block', {
      type: 'button', disabled: errors.length > 0,
      onclick: () => {
        const m = build();
        if (!m) return;
        fill(root, renderBoard(m, { draft: true, onBack: draw }));
        window.scrollTo(0, 0);
      },
    }, icon('trophy'), 'Registrar resultado');
    // Opcional: acompanhar o placar durante a partida (fica salvo "em andamento").
    const live = h('button.btn.btn-outline.btn-block', {
      type: 'button', disabled: errors.length > 0,
      onclick: async () => {
        const m = build();
        if (!m) return;
        live.disabled = true;
        try {
          await saveMatch(m);
          toast('Partida iniciada. Boa sorte!', 'success');
          location.replace(`#/placar/${m.id}`);
        } catch (ex) {
          err.textContent = `Não foi possível salvar: ${ex.message}`;
          live.disabled = false;
        }
      },
    }, icon('cards'), 'Acompanhar placar durante a partida');
    return [header('Conferir participantes', s.mode === 'duplas' ? 'Duplas · 2 contra 2' : 'Trios · 3 contra 3'), progress(),
      h('div.review', teamBox('A', s.a), h('div.vs', 'vs'), teamBox('B', s.b)),
      h('label.field.target-field', h('span', `Meta de vitória (padrão ${fmtInt(DEFAULT_TARGET)})`), target),
      err, h('div.stack', start, live)];
  }

  function draw() {
    const content = s.step === 1 ? stepMode() : s.step === 2 ? stepTeam('A') : s.step === 3 ? stepTeam('B') : stepReview();
    fill(root, content);
    window.scrollTo(0, 0);
  }
  draw();
  return root;
}
