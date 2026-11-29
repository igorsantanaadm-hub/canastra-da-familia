// Partidas pendentes de sincronização, erros e conflitos.
import { h, icon, toast, confirmDialog, emptyState, busy } from '../ui.js';
import { state, isAdmin, reload, runSync, syncStatus } from '../store.js';
import * as sync from '../sync.js';
import { teamNames } from '../components.js';
import { fmtDateTime } from '../format.js';
import { fmtInt, SITUATION_LABEL, situationOf } from '../rules.js';

const STATE_LABEL = { pendente: 'Aguardando sincronização', sincronizando: 'Sincronizando', erro: 'Erro', conflito: 'Conflito' };

export function render() {
  const st = syncStatus();
  const q = [...state.queue].sort((a, b) => String(b.changed_at).localeCompare(String(a.changed_at)));
  return h('div.view.sync-view',
    h('div.page-head',
      h('button.icon-btn', { type: 'button', 'aria-label': 'Voltar', onclick: () => (history.length > 1 ? history.back() : (location.hash = '#/inicio')) }, icon('back')),
      h('div', h('h1', 'Sincronização'), h('p.muted', `${state.online ? 'Online' : 'Offline'} · ${st.label}`))),
    h('div.stat-grid',
      h('div.stat-tile', h('span.stat-label', 'Conexão'), h('span.stat-value', state.online ? 'Online' : 'Offline')),
      h('div.stat-tile', h('span.stat-label', 'Pendentes'), h('span.stat-value', fmtInt(q.length)))),
    state.lastError ? h('p.notice.notice-error', icon('alert'), state.lastError) : null,
    h('p.muted.small', state.lastSyncAt ? `Última sincronização: ${fmtDateTime(state.lastSyncAt)}` : 'Ainda não sincronizado com o servidor.'),
    h('button.btn.btn-primary.btn-block', {
      type: 'button', disabled: !navigator.onLine || state.syncing,
      onclick: async (e) => { busy(e.currentTarget, true, 'Sincronizando…'); await runSync({ includeErrors: true }); toast(state.lastError || (state.queue.length ? 'Ainda há itens pendentes.' : 'Tudo sincronizado!'), state.lastError ? 'error' : 'success'); },
    }, icon('sync'), 'Sincronizar agora'),
    q.length ? h('div.list', q.map(entryCard)) : emptyState('Nenhuma partida pendente. Tudo foi enviado ao servidor.'));
}

function entryCard(e) {
  const r = e.record;
  const bad = e.state === 'erro' || e.state === 'conflito';
  return h(`article.card.queue-card${bad ? '.card-warn' : ''}`,
    h('div.qc-head', h(`span.badge.badge-sync-${bad ? 'error' : 'pending'}`, icon(bad ? 'alert' : 'cloud'), STATE_LABEL[e.state] || e.state),
      h('span.muted.small', fmtDateTime(e.changed_at))),
    h('p', h('strong', `${teamNames(r.team_a, { short: true })} ${fmtInt(r.score_a)} × ${fmtInt(r.score_b)} ${teamNames(r.team_b, { short: true })}`)),
    h('p.muted.small', `${SITUATION_LABEL[situationOf(r)]} · ${e.base_version ? 'alteração de partida existente' : 'nova partida'}`),
    e.error ? h('p.small', e.error) : null,
    e.state === 'conflito' && e.server ? h('p.small', `Versão do servidor: ${fmtInt(e.server.score_a)} × ${fmtInt(e.server.score_b)} · ${SITUATION_LABEL[situationOf(e.server)]} · alterada por ${e.server.updated_by_name || '—'} em ${fmtDateTime(e.server.updated_at)}`) : null,
    h('div.row-actions',
      h('a.btn.btn-sm.btn-ghost', { href: `#/partida/${e.id}` }, 'Ver partida'),
      e.state === 'erro' ? h('button.btn.btn-sm.btn-outline', { type: 'button', onclick: async () => { await sync.retry(e.id); await reload(); runSync({ includeErrors: true }); } }, 'Tentar novamente') : null,
      e.state === 'conflito' && isAdmin() ? h('button.btn.btn-sm.btn-outline', {
        type: 'button',
        onclick: async () => {
          const ok = await confirmDialog({ title: 'Manter a versão deste aparelho', message: 'A versão do servidor será substituída pela versão deste aparelho. A alteração ficará registrada na auditoria.', confirmText: 'Substituir', danger: true });
          if (!ok) return;
          await sync.keepLocal(e.id); await reload(); runSync();
        },
      }, 'Manter minha versão') : null,
      bad ? h('button.btn.btn-sm.btn-ghost.danger', {
        type: 'button',
        onclick: async () => {
          const ok = await confirmDialog({ title: 'Descartar alteração local', message: e.state === 'conflito' ? 'A versão do servidor será mantida e a deste aparelho descartada.' : 'Esta alteração não será enviada ao servidor.', confirmText: 'Descartar', danger: true });
          if (!ok) return;
          await sync.discard(e.id); await reload(); toast('Alteração local descartada.');
        },
      }, 'Descartar minha versão') : null));
}
