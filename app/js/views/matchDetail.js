// Detalhes da partida, correção e exclusão (admin) e trilha de auditoria.
import { h, icon, toast, modal, promptDialog, avatar, emptyState } from '../ui.js';
import { state, matchById, participant, isAdmin, saveMatch, queueEntry } from '../store.js';
import { situationBadge, localBadge, teamNames } from '../components.js';
import { RESULT_LABEL, fmtInt, validateMatch, toInt, situationOf, TEAM_SIZE } from '../rules.js';
import { fmtDateTime, isoToSpLocal, spLocalToIso } from '../format.js';
import { fetchAudit, isConfigured } from '../remote.js';

export function render({ id }) {
  const m = matchById(id);
  if (!m) return h('div.view', emptyState('Partida não encontrada.', h('a.btn.btn-primary', { href: '#/partidas' }, 'Ver partidas')));
  const q = queueEntry(id);

  const side = (s) => {
    const ids = s === 'A' ? m.team_a : m.team_b;
    const score = s === 'A' ? m.score_a : m.score_b;
    const won = m.status === 'finalizada' && m.winner === s;
    return h(`section.detail-team.team-${s.toLowerCase()}${won ? '.won' : ''}`,
      h('header', h('span.team-label', `Equipe ${s}`), won ? h('span.win-tag', icon('trophy'), 'Vencedora') : null,
        m.forfeit_team === s ? h('span.forfeit-tag', icon('flag'), 'Desistiu') : null),
      h('div.detail-score', fmtInt(score)),
      h('ul.team-members', ids.map((pid) => h('li', avatar(participant(pid), 'sm'), participant(pid).name))));
  };

  const sit = situationOf(m);
  const resultText = m.status !== 'finalizada' ? 'Partida em andamento'
    : m.winner ? `Vitória da Equipe ${m.winner} (${teamNames(m.winner === 'A' ? m.team_a : m.team_b, { short: true })})` : 'Empate';

  const info = [
    ['Situação', situationBadge(m)],
    ['Resultado', resultText],
    ['Modalidade', m.mode === 'duplas' ? 'Duplas (2 × 2)' : 'Trios (3 × 3)'],
    ['Meta', `${fmtInt(m.target)} pontos`],
    ['Início', fmtDateTime(m.started_at)],
    ['Término', m.ended_at ? fmtDateTime(m.ended_at) : '—'],
    m.end_reason ? [m.result_type === 'desistencia' ? 'Motivo da desistência' : 'Motivo do encerramento', m.end_reason] : null,
    ['Registrado por', m.created_by_name || '—'],
    ['Última alteração', `${m.updated_by_name || '—'} · ${fmtDateTime(m.updated_at)}`],
    m.deleted ? ['Exclusão', m.delete_reason || 'Sem motivo informado'] : null,
  ].filter(Boolean);

  const audit = h('div.audit');
  const root = h('div.view.match-detail',
    h('div.page-head',
      h('button.icon-btn', { type: 'button', 'aria-label': 'Voltar', onclick: () => (history.length > 1 ? history.back() : (location.hash = '#/partidas')) }, icon('back')),
      h('div', h('h1', 'Detalhes da partida'), h('p.muted', fmtDateTime(m.ended_at || m.started_at)))),
    q ? h(`div.notice${q.state === 'erro' || q.state === 'conflito' ? '.notice-error' : ''}`, icon(q.state === 'conflito' || q.state === 'erro' ? 'alert' : 'cloud'),
      h('div', h('strong', localBadge(m)), q.error ? h('p', q.error) : h('p', 'Esta versão está salva neste aparelho e será enviada quando houver conexão.'),
        h('a.link', { href: '#/sincronizacao' }, 'Ver sincronização'))) : null,
    h('div.detail-teams', side('A'), h('div.vs', 'vs'), side('B')),
    h('dl.info-list', info.map(([k, v]) => [h('dt', k), h('dd', v)])),
    h('div.stack',
      m.status === 'em_andamento' && !m.deleted ? h('a.btn.btn-primary.btn-lg.btn-block', { href: `#/placar/${m.id}` }, icon('cards'), 'Abrir placar') : null,
      isAdmin() ? h('div.end-grid',
        h('button.btn.btn-outline', { type: 'button', onclick: () => editMatch(m) }, icon('edit'), 'Corrigir'),
        m.deleted
          ? h('button.btn.btn-outline', { type: 'button', onclick: () => restoreMatch(m) }, icon('refresh'), 'Restaurar')
          : h('button.btn.btn-outline.danger', { type: 'button', onclick: () => deleteMatch(m) }, icon('trash'), 'Excluir')) : null),
    isAdmin() ? audit : null);

  if (isAdmin() && isConfigured() && navigator.onLine && !q) loadAudit(m.id, audit);
  return root;
}

async function loadAudit(id, box) {
  box.replaceChildren(h('h2', 'Histórico de alterações'), h('p.muted', 'Carregando…'));
  try {
    const rows = await fetchAudit('matches', id);
    const label = { insert: 'Criou', update: 'Alterou', delete: 'Apagou' };
    box.replaceChildren(h('h2', 'Histórico de alterações'),
      rows.length ? h('ul.audit-list', rows.map((r) => h('li',
        h('div', h('strong', r.changed_by_name || '—'), ` · ${label[r.action] || r.action}`),
        h('span.muted.small', fmtDateTime(r.changed_at)),
        diffText(r.old_data, r.new_data)))) : h('p.muted', 'Sem registros.'));
  } catch (e) {
    box.replaceChildren(h('h2', 'Histórico de alterações'), h('p.muted', `Não foi possível carregar: ${e.message}`));
  }
}

const FIELD_LABEL = {
  score_a: 'Pontos A', score_b: 'Pontos B', status: 'Situação', result_type: 'Resultado', winner: 'Vencedor',
  forfeit_team: 'Desistente', end_reason: 'Motivo', deleted: 'Excluída', delete_reason: 'Motivo da exclusão',
  team_a: 'Equipe A', team_b: 'Equipe B', ended_at: 'Término', started_at: 'Início', target: 'Meta', mode: 'Modalidade',
};

function diffText(oldD, newD) {
  if (!oldD || !newD) return null;
  const fmt = (k, v) => {
    if (v === null || v === undefined || v === '') return '—';
    if (k === 'team_a' || k === 'team_b') return teamNames(v, { short: true });
    if (k === 'ended_at' || k === 'started_at') return fmtDateTime(v);
    if (k === 'result_type') return RESULT_LABEL[v] || v;
    if (typeof v === 'boolean') return v ? 'sim' : 'não';
    return String(v);
  };
  const changes = Object.keys(FIELD_LABEL).filter((k) => JSON.stringify(oldD[k]) !== JSON.stringify(newD[k]));
  if (!changes.length) return null;
  return h('ul.diff', changes.map((k) => h('li', `${FIELD_LABEL[k]}: ${fmt(k, oldD[k])} → ${fmt(k, newD[k])}`)));
}

async function deleteMatch(m) {
  const reason = await promptDialog({
    title: 'Excluir partida',
    message: 'A partida deixará de contar nas estatísticas. O registro fica guardado na auditoria e pode ser restaurado.',
    label: 'Motivo da exclusão', required: true, confirmText: 'Excluir', danger: true,
  });
  if (reason === null) return;
  await saveMatch({ ...m, deleted: true, delete_reason: reason });
  toast('Partida excluída.', 'info');
}

async function restoreMatch(m) {
  await saveMatch({ ...m, deleted: false, delete_reason: null });
  toast('Partida restaurada.', 'success');
}

/** Formulário de correção (somente admin). */
async function editMatch(m) {
  const size = TEAM_SIZE[m.mode];
  const people = [...state.participants];
  const res = await modal((close) => {
    const teamSel = (team, i) => h('select', { name: `${team}${i}` }, people.map((p) => h('option', { value: p.id, selected: (team === 'a' ? m.team_a : m.team_b)[i] === p.id }, p.active ? p.name : `${p.name} (inativo)`)));
    const sa = h('input.input-lg', { type: 'text', inputmode: 'numeric', value: String(m.score_a) });
    const sb = h('input.input-lg', { type: 'text', inputmode: 'numeric', value: String(m.score_b) });
    const target = h('input', { type: 'text', inputmode: 'numeric', value: String(m.target) });
    const status = h('select',
      h('option', { value: 'normal', selected: m.result_type === 'normal' }, 'Vitória normal'),
      h('option', { value: 'extraordinario', selected: m.result_type === 'extraordinario' }, 'Encerramento extraordinário / empate'),
      h('option', { value: 'desistencia', selected: m.result_type === 'desistencia' }, 'Desistência'),
      h('option', { value: 'em_andamento', selected: m.status === 'em_andamento' }, 'Em andamento'));
    const forfeit = h('select', h('option', { value: 'A', selected: m.forfeit_team === 'A' }, 'Equipe A'), h('option', { value: 'B', selected: m.forfeit_team === 'B' }, 'Equipe B'));
    const forfeitField = h('label.field', h('span', 'Equipe que desistiu'), forfeit);
    const reason = h('textarea', { rows: 2, maxlength: 500 }, m.end_reason || '');
    const started = h('input', { type: 'datetime-local', value: isoToSpLocal(m.started_at) });
    const ended = h('input', { type: 'datetime-local', value: isoToSpLocal(m.ended_at || new Date().toISOString()) });
    const err = h('p.form-error');
    const syncForfeit = () => { forfeitField.hidden = status.value !== 'desistencia'; };
    status.addEventListener('change', syncForfeit);
    syncForfeit();
    const grid = h('div.edit-teams',
      h('fieldset', h('legend', 'Equipe A'), Array.from({ length: size }, (_, i) => teamSel('a', i))),
      h('fieldset', h('legend', 'Equipe B'), Array.from({ length: size }, (_, i) => teamSel('b', i))));
    return [
      grid,
      h('div.two-col', h('label.field', h('span', 'Pontos Equipe A'), sa), h('label.field', h('span', 'Pontos Equipe B'), sb)),
      h('div.two-col', h('label.field', h('span', 'Situação'), status), forfeitField),
      h('div.two-col', h('label.field', h('span', 'Início'), started), h('label.field', h('span', 'Término'), ended)),
      h('label.field', h('span', 'Meta de pontos'), target),
      h('label.field', h('span', 'Motivo (encerramento/desistência)'), reason),
      err,
      h('div.modal-actions',
        h('button.btn.btn-ghost', { type: 'button', onclick: () => close(null) }, 'Cancelar'),
        h('button.btn.btn-primary', {
          type: 'button',
          onclick: () => {
            const next = { ...m };
            next.team_a = [...grid.querySelectorAll('fieldset')[0].querySelectorAll('select')].map((s) => s.value);
            next.team_b = [...grid.querySelectorAll('fieldset')[1].querySelectorAll('select')].map((s) => s.value);
            next.score_a = toInt(sa.value);
            next.score_b = toInt(sb.value);
            next.target = toInt(target.value);
            next.started_at = spLocalToIso(started.value) || m.started_at;
            const kind = status.value;
            if (kind === 'em_andamento') {
              Object.assign(next, { status: 'em_andamento', result_type: null, winner: null, forfeit_team: null, ended_at: null, end_reason: null });
            } else {
              const higher = next.score_a > next.score_b ? 'A' : next.score_b > next.score_a ? 'B' : null;
              next.status = 'finalizada';
              next.result_type = kind;
              next.forfeit_team = kind === 'desistencia' ? forfeit.value : null;
              next.winner = kind === 'desistencia' ? (forfeit.value === 'A' ? 'B' : 'A') : higher;
              next.ended_at = spLocalToIso(ended.value) || new Date().toISOString();
              next.end_reason = reason.value.trim() || null;
            }
            const errors = validateMatch(next, state.participantsById, { allowInactive: true });
            if (errors.length) { err.textContent = [...new Set(errors)].join(' '); return; }
            close(next);
          },
        }, 'Salvar correção')),
    ];
  }, { title: 'Corrigir partida', wide: true });
  if (!res) return;
  await saveMatch(res);
  toast('Correção salva. Ela será sincronizada com todos.', 'success');
}
