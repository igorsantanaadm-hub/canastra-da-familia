// Família: participantes, contas (admin), backup/restauração, exportações e preferências.
import { h, icon, avatar, toast, modal, confirmDialog, busy, fill } from '../ui.js';
import { state, isAdmin, liveMatches, reload, runSync, participant } from '../store.js';
import { individualStats } from '../stats.js';
import { fmtInt } from '../rules.js';
import { fmtPct, fmtDateTime, plural } from '../format.js';
import * as remote from '../remote.js';
import * as db from '../db.js';
import { exportMatchesCsv, exportRankingCsv, downloadBackup, readBackupFile, restoreBackup } from '../export.js';
import { rankingRows } from './ranking.js';
import { logout, setNewPassword } from '../auth.js';
import { getTheme, setTheme } from '../theme.js';
import { pickImage, uploadPhoto, setMyPhoto } from '../photo.js';

/** Bloco de foto: avatar + "Enviar foto" + "Remover". onChange(url|null) é chamado após o envio. */
function photoPicker(p, onChange) {
  let current = { ...p };
  const preview = h('span.photo-preview', avatar(current, 'xl'));
  const err = h('p.form-error');
  const removeBtn = h('button.btn.btn-ghost.btn-sm', { type: 'button', hidden: !current.photo_url }, 'Remover foto');
  const sendBtn = h('button.btn.btn-outline.btn-sm', { type: 'button', disabled: !navigator.onLine }, icon('upload'), current.photo_url ? 'Trocar foto' : 'Enviar foto');
  const set = async (url) => {
    await onChange(url);
    current = { ...current, photo_url: url };
    preview.replaceChildren(avatar(current, 'xl'));
    removeBtn.hidden = !url;
  };
  const label = () => { sendBtn.replaceChildren(icon('upload'), current.photo_url ? 'Trocar foto' : 'Enviar foto'); };
  sendBtn.addEventListener('click', async () => {
    err.textContent = '';
    const file = await pickImage();
    if (!file) return;
    busy(sendBtn, true, 'Enviando…');
    try { await set(await uploadPhoto(p.id, file)); } catch (e) { err.textContent = e.message; } finally { busy(sendBtn, false); label(); }
  });
  removeBtn.addEventListener('click', async () => {
    err.textContent = '';
    try { await set(null); } catch (e) { err.textContent = e.message; }
  });
  return h('div.photo-picker', preview, h('div.photo-actions', sendBtn, removeBtn,
    !navigator.onLine ? h('span.muted.small', 'Conecte-se à internet para enviar fotos.') : null), err);
}

export function render({ tab } = {}) {
  const admin = isAdmin();
  const tabs = [['membros', 'Pessoas'], admin ? ['contas', 'Contas'] : null, ['dados', 'Dados'], ['conta', 'Conta']].filter(Boolean);
  const current = tabs.some(([k]) => k === tab) ? tab : 'membros';
  const body = { membros, contas, dados, conta }[current]();
  return h('div.view.family',
    h('div.page-head', h('div', h('h1', 'Família'), h('p.muted', admin ? 'Administração e preferências' : 'Participantes e preferências'))),
    h('div.tabs', { role: 'tablist' }, tabs.map(([k, l]) => h(`a.tab${current === k ? '.active' : ''}`, { href: `#/familia/${k}`, role: 'tab' }, l))),
    body);
}

// ---------------------------------------------------------------------
function membros() {
  const stats = new Map(individualStats(liveMatches(), state.participants).map((r) => [r.id, r]));
  const admin = isAdmin();
  const list = [...state.participants].sort((a, b) => (b.active - a.active) || a.name.localeCompare(b.name, 'pt-BR'));
  return h('div.stack',
    admin ? h('button.btn.btn-primary.btn-block', { type: 'button', onclick: () => editParticipant(), disabled: !navigator.onLine }, icon('plus'), 'Novo participante') : null,
    admin && !navigator.onLine ? h('p.muted.small', 'O cadastro de participantes exige conexão com a internet.') : null,
    h('div.list', list.map((p) => {
      const s = stats.get(p.id);
      return h('article.member-card', { class: p.active ? '' : 'is-inactive' },
        avatar(p, 'lg'),
        h('div.member-info',
          h('strong', p.name, !p.active ? h('span.badge.badge-excluida', 'Desativado') : null, state.me?.id === p.id ? h('span.badge.badge-normal', 'Você') : null),
          h('span.muted.small', s?.games ? `${plural(s.games, 'partida', 'partidas')} · ${plural(s.wins, 'vitória', 'vitórias')} · ${fmtPct(s.winRate)}` : 'Nenhuma partida ainda')),
        admin ? h('button.icon-btn', { type: 'button', 'aria-label': `Editar ${p.name}`, onclick: () => editParticipant(p), disabled: !navigator.onLine }, icon('edit')) : null);
    })));
}

async function editParticipant(p = null) {
  const res = await modal((close) => {
    const name = h('input', { type: 'text', maxlength: 60, required: true, value: p?.name || '' });
    let photoUrl = p?.photo_url || null;
    const active = h('input', { type: 'checkbox', checked: p ? p.active : true });
    const err = h('p.form-error');
    const btn = h('button.btn.btn-primary', { type: 'submit' }, 'Salvar');
    return h('form.form', {
      onsubmit: async (e) => {
        e.preventDefault();
        const n = name.value.trim();
        if (!n) { err.textContent = 'Informe o nome.'; return; }
        const dup = state.participants.find((x) => x.id !== p?.id && x.name.trim().toLowerCase() === n.toLowerCase());
        if (dup) { err.textContent = 'Já existe um participante com esse nome.'; return; }
        if (p && p.active && !active.checked) {
          const ok = await confirmDialog({ title: 'Desativar participante', message: `${n} não poderá ser escolhido(a) em novas partidas. O histórico será preservado.`, confirmText: 'Desativar', danger: true });
          if (!ok) return;
        }
        busy(btn, true, 'Salvando…');
        try {
          const row = await remote.saveParticipant({ id: p?.id, name: n, photo_url: photoUrl, active: active.checked });
          await db.put('participants', row);
          close(row);
        } catch (ex) {
          err.textContent = ex.message;
        } finally { busy(btn, false); }
      },
    },
    h('label.field', h('span', 'Nome'), name),
    p ? h('div.field', h('span', 'Foto'), photoPicker(p, (url) => { photoUrl = url; }))
      : h('p.muted.small', 'Depois de salvar, edite o participante para enviar a foto.'),
    h('label.check', active, 'Ativo (pode ser escolhido em novas partidas)'),
    err,
    h('div.modal-actions', h('button.btn.btn-ghost', { type: 'button', onclick: () => close(null) }, 'Cancelar'), btn));
  }, { title: p ? 'Editar participante' : 'Novo participante' });
  if (res) { await reload(); toast('Participante salvo.', 'success'); }
}

// ---------------------------------------------------------------------
function contas() {
  const box = h('div.stack');
  const load = async () => {
    if (!navigator.onLine) { box.replaceChildren(h('p.notice', icon('cloudOff'), 'A gestão de contas exige conexão com a internet.')); return; }
    box.replaceChildren(h('p.muted', 'Carregando contas…'));
    try {
      const [profiles, conflicts] = await Promise.all([remote.fetchProfiles(), remote.fetchConflicts().catch(() => [])]);
      fill(box,
        conflicts.length ? h('section.card.card-warn', h('h2', icon('alert'), `Conflitos de sincronização (${conflicts.length})`),
          h('ul.conflict-list', conflicts.map((c) => h('li',
            h('div', h('strong', c.reported_name || '—'), ` · ${fmtDateTime(c.created_at)}`),
            h('span.small', `Partida: ${teamLabel(c.local_data)} — versão local ${fmtInt(c.local_data?.score_a)} × ${fmtInt(c.local_data?.score_b)}; servidor ${c.server_data ? `${fmtInt(c.server_data.score_a)} × ${fmtInt(c.server_data.score_b)}` : 'indisponível'}`),
            h('div.row-actions',
              h('a.btn.btn-sm.btn-ghost', { href: `#/partida/${c.match_id}` }, 'Abrir partida'),
              h('button.btn.btn-sm.btn-outline', { type: 'button', onclick: async () => { await remote.resolveConflict(c.id, state.user.id); toast('Conflito marcado como resolvido.'); load(); } }, 'Marcar como resolvido')))))) : null,
        familyCodeCard(),
        h('details.card', h('summary', h('strong', 'Criar conta manualmente')),
          h('button.btn.btn-outline.btn-block', { type: 'button', onclick: () => createAccount(load) }, icon('plus'), 'Criar conta para familiar'),
          h('p.muted.small', 'Contas criadas pelo painel do Supabase também aparecem aqui como "Inativa". Vincule ao participante e ative.')),
        h('div.list', profiles.map((pr) => accountCard(pr, load))));
    } catch (e) {
      box.replaceChildren(h('p.notice.notice-error', `Não foi possível carregar as contas: ${e.message}`));
    }
  };
  load();
  return box;
}

/** Admin: define o código que os familiares usam para se cadastrar sozinhos. */
function familyCodeCard() {
  const status = h('p.muted.small', 'Carregando…');
  const input = h('input', { type: 'text', autocomplete: 'off', autocapitalize: 'characters', minlength: 6, placeholder: 'Novo código (mín. 6 caracteres)' });
  const err = h('p.form-error');
  const show = (at) => { status.textContent = at ? `Código definido em ${fmtDateTime(at)}. Por segurança ele não é exibido; para mudar, defina outro.` : 'Nenhum código definido: ninguém consegue se cadastrar sozinho ainda.'; };
  remote.familyCodeInfo().then(show).catch((e) => { status.textContent = e.message; });
  const btn = h('button.btn.btn-primary', { type: 'submit' }, 'Salvar código');
  return h('section.card',
    h('h2', icon('key'), 'Código da família'),
    h('p', 'Familiares criam a própria conta no app e digitam este código para entrar. Envie-o só no grupo da família.'),
    status,
    h('form.two-col', {
      onsubmit: async (e) => {
        e.preventDefault();
        err.textContent = '';
        const code = input.value.trim();
        if (code.length < 6) { err.textContent = 'Use pelo menos 6 caracteres.'; return; }
        busy(btn, true, 'Salvando…');
        try {
          await remote.setFamilyCode(code);
          show(new Date().toISOString());
          input.value = '';
          toast(`Código salvo: ${code.toUpperCase()}`, 'success', 6000);
        } catch (ex) { err.textContent = ex.message; } finally { busy(btn, false); }
      },
    }, input, btn),
    err,
    h('p.muted.small', 'Letras maiúsculas e minúsculas são tratadas como iguais. Trocar o código não afeta quem já entrou.'));
}

function teamLabel(d) {
  if (!d?.team_a) return '—';
  const n = (ids) => ids.map((id) => participant(id).name.split(' ')[0]).join(' & ');
  return `${n(d.team_a)} × ${n(d.team_b)}`;
}

function accountCard(pr, reloadList) {
  const p = pr.participant_id ? participant(pr.participant_id) : null;
  const self = pr.id === state.user.id;
  return h('article.member-card', { class: pr.active ? '' : 'is-inactive' },
    p ? avatar(p, 'md') : h('span.avatar.avatar-md', '?'),
    h('div.member-info',
      h('strong', p ? p.name : 'Sem participante vinculado', h(`span.badge.${pr.role === 'admin' ? 'badge-desistencia' : 'badge-normal'}`, pr.role === 'admin' ? 'Admin' : 'Familiar'),
        !pr.active ? h('span.badge.badge-excluida', 'Inativa') : null),
      h('span.muted.small', pr.email || pr.id)),
    h('button.icon-btn', { type: 'button', 'aria-label': 'Editar conta', onclick: () => editAccount(pr, self, reloadList) }, icon('edit')));
}

async function editAccount(pr, self, reloadList) {
  const linked = new Set();
  try { for (const x of await remote.fetchProfiles()) if (x.participant_id && x.id !== pr.id) linked.add(x.participant_id); } catch { /* ignore */ }
  const res = await modal((close) => {
    const part = h('select', h('option', { value: '' }, '— Nenhum —'),
      state.participants.filter((x) => x.active || x.id === pr.participant_id).map((x) => h('option', { value: x.id, selected: x.id === pr.participant_id, disabled: linked.has(x.id) }, x.name + (linked.has(x.id) ? ' (já vinculado)' : ''))));
    const role = h('select', h('option', { value: 'familiar', selected: pr.role === 'familiar' }, 'Familiar'), h('option', { value: 'admin', selected: pr.role === 'admin' }, 'Administrador'));
    const active = h('input', { type: 'checkbox', checked: pr.active });
    const err = h('p.form-error');
    const btn = h('button.btn.btn-primary', { type: 'submit' }, 'Salvar');
    return h('form.form', {
      onsubmit: async (e) => {
        e.preventDefault();
        if (self && (!active.checked || role.value !== 'admin')) {
          const ok = await confirmDialog({ title: 'Atenção', message: 'Você está removendo seu próprio acesso de administrador. Continuar?', danger: true, confirmText: 'Continuar' });
          if (!ok) return;
        }
        busy(btn, true, 'Salvando…');
        try {
          await remote.updateProfile(pr.id, { participant_id: part.value || null, role: role.value, active: active.checked });
          try { await remote.adminUsers('set_active', { user_id: pr.id, active: active.checked }); } catch { /* opcional */ }
          close(true);
        } catch (ex) { err.textContent = ex.message; } finally { busy(btn, false); }
      },
    },
    h('p.muted', pr.email || ''),
    h('label.field', h('span', 'Participante vinculado'), part),
    h('label.field', h('span', 'Permissão'), role),
    h('label.check', active, 'Conta ativa (pode entrar e registrar partidas)'),
    err,
    h('div.modal-actions', h('button.btn.btn-ghost', { type: 'button', onclick: () => close(null) }, 'Cancelar'), btn));
  }, { title: 'Editar conta' });
  if (res) { toast('Conta atualizada.', 'success'); reloadList(); runSync(); }
}

async function createAccount(reloadList) {
  const res = await modal((close) => {
    const email = h('input', { type: 'email', required: true, placeholder: 'email@exemplo.com' });
    const part = h('select', { required: true }, h('option', { value: '' }, 'Selecione…'), state.participants.filter((p) => p.active).map((p) => h('option', { value: p.id }, p.name)));
    const role = h('select', h('option', { value: 'familiar' }, 'Familiar'), h('option', { value: 'admin' }, 'Administrador'));
    const mode = h('select', h('option', { value: 'invite' }, 'Enviar convite por e-mail (a pessoa cria a senha)'), h('option', { value: 'password' }, 'Definir senha provisória agora'));
    const pass = h('input', { type: 'text', minlength: 8, placeholder: 'Mínimo 8 caracteres', autocomplete: 'off' });
    const passField = h('label.field', { hidden: true }, h('span', 'Senha provisória'), pass);
    mode.addEventListener('change', () => { passField.hidden = mode.value !== 'password'; });
    const err = h('p.form-error');
    const btn = h('button.btn.btn-primary', { type: 'submit' }, 'Criar conta');
    return h('form.form', {
      onsubmit: async (e) => {
        e.preventDefault();
        err.textContent = '';
        if (!part.value) { err.textContent = 'Selecione o participante.'; return; }
        if (mode.value === 'password' && pass.value.length < 8) { err.textContent = 'A senha deve ter pelo menos 8 caracteres.'; return; }
        busy(btn, true, 'Criando…');
        try {
          await remote.adminUsers('create', {
            email: email.value.trim(), participant_id: part.value, role: role.value,
            password: mode.value === 'password' ? pass.value : undefined,
            redirect_to: location.origin + location.pathname,
          });
          close(true);
        } catch (ex) { err.textContent = ex.message; } finally { busy(btn, false); }
      },
    },
    h('label.field', h('span', 'E-mail do familiar'), email),
    h('label.field', h('span', 'Participante'), part),
    h('label.field', h('span', 'Permissão'), role),
    h('label.field', h('span', 'Como definir a senha'), mode), passField,
    err,
    h('p.muted.small', 'Requer a função "admin-users" publicada no Supabase (veja docs/CONFIGURACAO.md). Alternativa: crie o usuário em Authentication → Users no painel do Supabase e depois ative-o aqui.'),
    h('div.modal-actions', h('button.btn.btn-ghost', { type: 'button', onclick: () => close(null) }, 'Cancelar'), btn));
  }, { title: 'Criar conta' });
  if (res) { toast('Conta criada!', 'success'); reloadList(); }
}

// ---------------------------------------------------------------------
function dados() {
  const admin = isAdmin();
  return h('div.stack',
    h('section.card', h('h2', icon('download'), 'Exportar'),
      h('div.stack',
        h('button.btn.btn-outline.btn-block', { type: 'button', onclick: () => exportMatchesCsv(state.matches.filter((m) => !m.deleted)) }, 'Histórico de partidas (CSV)'),
        h('button.btn.btn-outline.btn-block', { type: 'button', onclick: () => exportRankingCsv(rankingRows('individual', 'wins', 0), 'individual') }, 'Ranking individual (CSV)'),
        h('button.btn.btn-outline.btn-block', { type: 'button', onclick: () => exportRankingCsv([...rankingRows('duplas', 'wins', 0), ...rankingRows('trios', 'wins', 0)], 'equipes') }, 'Ranking de duplas e trios (CSV)'),
        h('p.muted.small', 'Para PDF, use o botão de impressora nas telas de Partidas, Ranking e Estatísticas e escolha "Salvar como PDF".'))),
    admin ? h('section.card', h('h2', icon('shield'), 'Backup'),
      h('p.muted', 'O backup inclui participantes e todas as partidas (inclusive excluídas). Guarde o arquivo em local seguro.'),
      h('button.btn.btn-primary.btn-block', { type: 'button', onclick: () => downloadBackup() }, icon('download'), 'Baixar backup (JSON)'),
      restoreBlock()) : null,
    h('section.card', h('h2', icon('sync'), 'Sincronização'),
      h('p.muted', state.lastSyncAt ? `Última sincronização: ${fmtDateTime(state.lastSyncAt)}` : 'Ainda não sincronizado.'),
      h('div.stack',
        h('a.btn.btn-outline.btn-block', { href: '#/sincronizacao' }, 'Ver partidas pendentes'),
        h('button.btn.btn-ghost.btn-block', { type: 'button', onclick: async (e) => { busy(e.currentTarget, true, 'Atualizando…'); await runSync({ full: true }); busy(e.currentTarget, false); toast(state.lastError ? state.lastError : 'Dados atualizados.', state.lastError ? 'error' : 'success'); } }, icon('refresh'), 'Recarregar tudo do servidor'))));
}

function restoreBlock() {
  const input = h('input', { type: 'file', accept: 'application/json,.json', hidden: true });
  const out = h('div');
  input.addEventListener('change', async () => {
    const file = input.files[0];
    input.value = '';
    if (!file) return;
    out.replaceChildren();
    try {
      const backup = await readBackupFile(file);
      const ok = await confirmDialog({
        title: 'Restaurar backup',
        message: `Backup de ${fmtDateTime(backup.exported_at)} com ${backup.participants.length} participantes e ${backup.matches.length} partidas. Registros que já existem no servidor serão mantidos; apenas os ausentes serão adicionados (participantes são atualizados).`,
        confirmText: 'Restaurar', danger: true,
      });
      if (!ok) return;
      const res = await restoreBackup(backup);
      toast(`Restauração concluída: ${res.participants} participantes, ${res.inserted} partidas adicionadas.`, 'success', 6000);
      await runSync({ full: true });
    } catch (e) {
      out.replaceChildren(h('p.notice.notice-error', e.message));
    }
  });
  return h('div.stack', input,
    h('button.btn.btn-outline.btn-block', { type: 'button', disabled: !navigator.onLine, onclick: () => input.click() }, icon('upload'), 'Restaurar backup'),
    out);
}

// ---------------------------------------------------------------------
function conta() {
  const theme = getTheme();
  return h('div.stack',
    h('section.card', h('h2', 'Aparência'),
      h('div.segmented', [['auto', 'Automático'], ['light', 'Claro'], ['dark', 'Escuro']].map(([k, l]) =>
        h(`button${theme === k ? '.active' : ''}`, { type: 'button', onclick: (e) => { setTheme(k); for (const b of e.currentTarget.parentElement.children) b.classList.toggle('active', b === e.currentTarget); } }, l)))),
    state.me ? h('section.card', h('h2', 'Sua foto'),
      photoPicker(state.me, async (url) => {
        await setMyPhoto(url);
        await db.put('participants', { ...state.me, photo_url: url });
        await reload();
        toast(url ? 'Foto atualizada!' : 'Foto removida.', 'success');
      })) : null,
    h('section.card', h('h2', 'Conta'),
      h('p', h('strong', state.me?.name || 'Sem participante vinculado')),
      h('p.muted', `${state.user?.email || ''} · ${isAdmin() ? 'Administrador' : 'Familiar'}`),
      h('div.stack',
        h('button.btn.btn-outline.btn-block', { type: 'button', onclick: changePassword }, icon('key'), 'Alterar senha'),
        h('button.btn.btn-ghost.btn-block.danger', { type: 'button', onclick: doLogout }, icon('logout'), 'Sair'))));
}

async function changePassword() {
  await modal((close) => {
    const p1 = h('input', { type: 'password', minlength: 8, autocomplete: 'new-password' });
    const p2 = h('input', { type: 'password', minlength: 8, autocomplete: 'new-password' });
    const err = h('p.form-error');
    const btn = h('button.btn.btn-primary', { type: 'submit' }, 'Salvar');
    return h('form.form', {
      onsubmit: async (e) => {
        e.preventDefault();
        if (p1.value !== p2.value) { err.textContent = 'As senhas não conferem.'; return; }
        busy(btn, true);
        try { await setNewPassword(p1.value); toast('Senha alterada.', 'success'); close(true); } catch (ex) { err.textContent = ex.message; } finally { busy(btn, false); }
      },
    }, h('label.field', h('span', 'Nova senha'), p1), h('label.field', h('span', 'Repita a nova senha'), p2), err,
    h('div.modal-actions', h('button.btn.btn-ghost', { type: 'button', onclick: () => close() }, 'Cancelar'), btn));
  }, { title: 'Alterar senha' });
}

async function doLogout() {
  const pending = state.queue.length;
  const ok = await confirmDialog({
    title: 'Sair',
    message: pending
      ? `Atenção: há ${pending} partida(s) ainda não sincronizada(s) neste aparelho. Se sair agora, elas serão PERDIDAS. Conecte-se à internet e aguarde a sincronização antes de sair.`
      : 'Deseja sair da sua conta neste aparelho?',
    confirmText: pending ? 'Sair e descartar' : 'Sair', danger: !!pending,
  });
  if (!ok) return;
  await logout();
  location.hash = '#/inicio';
  location.reload();
}
