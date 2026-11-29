// Placar da partida em andamento e registro do resultado.
// Modo "draft" (padrão da nova partida): só o placar final + resultado; nada é salvo antes de encerrar.
import { h, icon, toast, modal, confirmDialog, promptDialog, avatar, emptyState, fill } from '../ui.js';
import { state, matchById, saveMatch, participant, isAdmin } from '../store.js';
import { teamNames } from '../components.js';
import { availableEndings, computeResult, toInt, validateScores, fmtInt } from '../rules.js';

export const live = false;

export function render({ id }) {
  const original = matchById(id);
  if (!original) return h('div.view', emptyState('Partida não encontrada neste aparelho.', h('a.btn.btn-primary', { href: '#/inicio' }, 'Voltar ao início')));
  if (original.status === 'finalizada' || original.deleted) {
    setTimeout(() => location.replace(`#/partida/${id}`), 0);
    return h('div.view');
  }
  return renderBoard({ ...original });
}

export function renderBoard(m, { draft = false, onBack = null } = {}) {
  const canEdit = isAdmin() || m.created_by === state.user?.id;
  let saveTimer = null;
  const root = h('div.view.scoreboard');
  const actions = h('div.end-actions');
  const status = h('div.sb-status');

  const persist = async (immediate = false) => {
    clearTimeout(saveTimer);
    if (!canEdit) return;
    if (draft && m.status !== 'finalizada') return; // rascunho: salva só ao registrar o resultado
    await saveMatch(m, { immediate });
  };
  const persistSoon = () => { clearTimeout(saveTimer); saveTimer = setTimeout(() => persist(false), 1200); };

  function teamCard(side) {
    const ids = side === 'A' ? m.team_a : m.team_b;
    const key = side === 'A' ? 'score_a' : 'score_b';
    const input = h('input.score-input', {
      type: 'text', inputmode: 'numeric', enterkeyhint: 'done', autocomplete: 'off',
      value: String(m[key]), 'aria-label': `Pontuação da Equipe ${side}`, disabled: !canEdit,
      oninput: () => {
        const cleaned = input.value.replace(/[^\d-]/g, '');
        if (cleaned !== input.value) input.value = cleaned;
        const v = toInt(input.value);
        input.classList.toggle('invalid', !Number.isInteger(v));
        if (Number.isInteger(v)) { m[key] = v; refresh(); persistSoon(); }
      },
      onfocus: () => input.select(),
    });
    const add = h('input.add-input', { type: 'text', inputmode: 'numeric', placeholder: '+ pts', 'aria-label': `Somar pontos à Equipe ${side}`, disabled: !canEdit });
    const addBtn = h('button.btn.btn-ghost.btn-sm', {
      type: 'button', disabled: !canEdit,
      onclick: () => {
        const v = toInt(add.value);
        if (!Number.isInteger(v) || v === 0) { add.focus(); return; }
        m[key] += v;
        input.value = String(m[key]);
        add.value = '';
        refresh();
        persistSoon();
        toast(`${v > 0 ? '+' : ''}${fmtInt(v)} para a Equipe ${side}`, 'info', 1500);
      },
    }, 'Somar');
    add.addEventListener('keydown', (e) => { if (e.key === 'Enter') addBtn.click(); });
    return h(`section.team-card.team-${side.toLowerCase()}`, { dataset: { side } },
      h('header', h('span.team-label', `Equipe ${side}`), h('span.lead-mark', icon('trophy'))),
      h('ul.team-members', ids.map((pid) => h('li', avatar(participant(pid), 'sm'), participant(pid).name))),
      input,
      draft ? null : h('div.add-row', add, addBtn),
      h('div.progress', h('span.progress-fill')));
  }

  const cards = h('div.team-cards', teamCard('A'), teamCard('B'));

  function refresh() {
    const t = m.target;
    for (const side of ['A', 'B']) {
      const el = cards.querySelector(`[data-side="${side}"]`);
      const score = side === 'A' ? m.score_a : m.score_b;
      const otherScore = side === 'A' ? m.score_b : m.score_a;
      el.classList.toggle('leading', score > otherScore);
      el.classList.toggle('reached', score >= t);
      el.querySelector('.progress-fill').style.width = `${Math.max(0, Math.min(100, (score / t) * 100))}%`;
    }
    const diff = Math.abs(m.score_a - m.score_b);
    const lead = m.score_a > m.score_b ? 'A' : m.score_b > m.score_a ? 'B' : null;
    status.replaceChildren(
      h('span', `Meta: ${fmtInt(t)} pontos`),
      h('span', lead ? `Equipe ${lead} na frente por ${fmtInt(diff)}` : 'Placar empatado'));
    drawActions();
  }

  function scoresOk() {
    const errs = validateScores(m.score_a, m.score_b);
    if (errs.length) { toast(errs.join(' '), 'error'); return false; }
    return true;
  }

  async function finish(kind, opts = {}) {
    let result;
    try { result = computeResult(m, kind, opts); } catch (e) { toast(e.message, 'error'); return; }
    Object.assign(m, result, { ended_at: new Date().toISOString() });
    if (draft) m.started_at = m.ended_at;
    await persist(true);
    toast('Partida registrada!', 'success');
    location.replace(`#/partida/${m.id}`);
  }

  const summary = (winner, extra) => h('div.confirm-summary',
    h('div.cs-row', h('span', `Equipe A · ${teamNames(m.team_a, { short: true })}`), h('strong', fmtInt(m.score_a))),
    h('div.cs-row', h('span', `Equipe B · ${teamNames(m.team_b, { short: true })}`), h('strong', fmtInt(m.score_b))),
    h('div.cs-result', winner ? [icon('trophy', 'icon-gold'), `Vencedor: Equipe ${winner}`] : [icon('equal'), 'Empate']),
    extra || null);

  async function onNormal() {
    if (!scoresOk()) return;
    const w = m.score_a > m.score_b ? 'A' : 'B';
    const ok = await confirmDialog({ title: 'Encerrar partida', message: 'Confirme o resultado final:', details: summary(w), confirmText: 'Confirmar vitória' });
    if (ok) finish('normal');
  }

  async function onExtraordinary() {
    if (!scoresOk()) return;
    const w = m.score_a > m.score_b ? 'A' : 'B';
    const reason = await promptDialog({
      title: 'Encerramento extraordinário',
      message: `A partida será encerrada antes de ${fmtInt(m.target)} pontos. O vencedor é definido pela maior pontuação.`,
      details: summary(w), confirmText: 'Encerrar partida',
    });
    if (reason !== null) finish('extraordinario', { reason });
  }

  async function onDraw() {
    if (!scoresOk()) return;
    const reason = await promptDialog({
      title: 'Encerrar com empate',
      message: 'As pontuações estão iguais. O empate não conta como vitória nem como derrota.',
      details: summary(null), confirmText: 'Registrar empate',
    });
    if (reason !== null) finish('empate', { reason });
  }

  async function onForfeit() {
    if (!scoresOk()) return;
    const res = await modal((close) => {
      let team = null;
      const reason = h('textarea', { rows: 3, maxlength: 500, placeholder: 'Opcional' });
      const err = h('p.form-error');
      const pick = (side) => h('button.pick-team', {
        type: 'button',
        onclick: (e) => {
          team = side;
          for (const b of e.currentTarget.parentElement.children) b.classList.toggle('selected', b === e.currentTarget);
          err.textContent = '';
        },
      }, h('strong', `Equipe ${side}`), h('span', teamNames(side === 'A' ? m.team_a : m.team_b, { short: true })), h('span.muted', `${fmtInt(side === 'A' ? m.score_a : m.score_b)} pts`));
      return [
        h('p', 'Qual equipe desistiu? A outra equipe será registrada como vencedora e o placar atual será preservado.'),
        h('div.pick-grid', pick('A'), pick('B')),
        h('label.field', h('span', 'Motivo da desistência (opcional)'), reason),
        err,
        h('div.modal-actions',
          h('button.btn.btn-ghost', { type: 'button', onclick: () => close(null) }, 'Cancelar'),
          h('button.btn.btn-danger', {
            type: 'button',
            onclick: () => { if (!team) { err.textContent = 'Selecione a equipe que desistiu.'; return; } close({ team, reason: reason.value }); },
          }, 'Registrar desistência')),
      ];
    }, { title: 'Registrar desistência' });
    if (!res) return;
    const ok = await confirmDialog({
      title: 'Confirmar desistência',
      message: `A Equipe ${res.team} desistiu. A Equipe ${res.team === 'A' ? 'B' : 'A'} vence por desistência.`,
      confirmText: 'Confirmar', danger: true,
    });
    if (ok) finish('desistencia', { forfeitTeam: res.team, reason: res.reason });
  }

  async function onDiscard() {
    const reason = await promptDialog({
      title: 'Descartar partida',
      message: 'A partida será marcada como excluída e não contará nas estatísticas.',
      confirmText: 'Descartar', danger: true,
    });
    if (reason === null) return;
    m.deleted = true;
    m.delete_reason = reason || 'Descartada durante a partida';
    await persist(true);
    toast('Partida descartada.', 'info');
    location.replace('#/inicio');
  }

  function drawActions() {
    if (!canEdit) {
      actions.replaceChildren(h('p.notice', icon('shield'), 'Somente quem iniciou a partida ou o administrador pode alterar este placar.'));
      return;
    }
    const av = availableEndings(m);
    const verb = draft ? 'Registrar' : 'Encerrar';
    if (draft && m.score_a === 0 && m.score_b === 0) av.empate = false;
    fill(actions,
      av.normal ? h('button.btn.btn-primary.btn-xl.btn-block', { type: 'button', onclick: onNormal }, icon('trophy'), `${verb}: vitória da Equipe ${m.score_a > m.score_b ? 'A' : 'B'}`) : null,
      av.empate ? h('button.btn.btn-gold.btn-lg.btn-block', { type: 'button', onclick: onDraw }, icon('equal'), `${verb} empate`) : null,
      h('div.end-grid',
        h('button.btn.btn-outline', { type: 'button', onclick: onExtraordinary, disabled: !av.extraordinario, title: av.extraordinario ? '' : 'Disponível antes da meta e com placar diferente' }, icon('stop'), 'Encerramento extraordinário'),
        h('button.btn.btn-outline', { type: 'button', onclick: onForfeit }, icon('flag'), 'Registrar desistência')),
      draft ? null : h('button.btn.btn-link.danger', { type: 'button', onclick: onDiscard }, icon('trash'), 'Descartar partida'));
  }

  root.append(
    h('div.page-head',
      onBack ? h('button.icon-btn', { type: 'button', 'aria-label': 'Voltar', onclick: onBack }, icon('back'))
        : h('a.icon-btn', { href: '#/inicio', 'aria-label': 'Voltar' }, icon('back')),
      h('div', h('h1', draft ? 'Resultado da partida' : 'Placar'), h('p.muted', m.mode === 'duplas' ? 'Duplas · 2 contra 2' : 'Trios · 3 contra 3'))),
    status, cards,
    h('p.muted.small.center', draft ? 'Digite o placar final de cada equipe e escolha como a partida terminou.' : 'O placar é salvo automaticamente neste aparelho, mesmo sem internet.'),
    actions);
  refresh();
  return root;
}
