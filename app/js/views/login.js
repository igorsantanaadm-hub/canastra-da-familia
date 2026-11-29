import { h, icon, toast, busy } from '../ui.js';
import { login, requestPasswordReset, setNewPassword, signUp } from '../auth.js';
import { listUnlinked, joinFamily } from '../remote.js';
import { participantChip } from '../components.js';

function brand() {
  return h('div.login-brand',
    h('img.login-logo', { src: 'icons/icon.svg', alt: '' }),
    h('h1', 'Canastra da Família'),
    h('p.muted', 'Placar, ranking e histórico das nossas partidas'));
}

function footer() {
  return h('footer.app-footer', 'Desenvolvido por Igor Santana');
}

export function renderNotConfigured() {
  return h('main.login-screen', h('div.login-card', brand(),
    h('div.notice.notice-warn', icon('alert'),
      h('div', h('strong', 'Configuração pendente'),
        h('p', 'Informe a URL do projeto e a chave pública (anon) do Supabase no arquivo ', h('code', 'js/config.js'), '. Veja o guia em ', h('code', 'docs/CONFIGURACAO.md'), '.')))),
  footer());
}

export function renderLogin({ onLoggedIn, message } = {}) {
  let mode = 'login';
  const card = h('div.login-card');
  const draw = () => {
    card.replaceChildren(brand(), mode === 'login' ? loginForm() : mode === 'signup' ? signupForm() : forgotForm());
  };

  const loginForm = () => {
    const email = h('input', { type: 'email', autocomplete: 'username', required: true, inputmode: 'email', placeholder: 'seu@email.com' });
    const pass = h('input', { type: 'password', autocomplete: 'current-password', required: true, placeholder: '••••••••' });
    const err = h('p.form-error', message || '');
    const btn = h('button.btn.btn-primary.btn-block.btn-lg', { type: 'submit' }, 'Entrar');
    return h('form.form', {
      onsubmit: async (e) => {
        e.preventDefault();
        err.textContent = '';
        busy(btn, true, 'Entrando…');
        try {
          await login(email.value, pass.value);
          onLoggedIn?.();
        } catch (ex) {
          err.textContent = ex.message;
        } finally {
          busy(btn, false);
        }
      },
    },
    h('label.field', h('span', 'E-mail'), email),
    h('label.field', h('span', 'Senha'), pass),
    err, btn,
    h('button.btn.btn-link', { type: 'button', onclick: () => { mode = 'forgot'; draw(); } }, 'Esqueci minha senha'),
    h('div.divider', h('span', 'Primeira vez aqui?')),
    h('button.btn.btn-outline.btn-block', { type: 'button', onclick: () => { mode = 'signup'; draw(); } }, 'Criar minha conta'));
  };

  const signupForm = () => {
    const email = h('input', { type: 'email', autocomplete: 'username', required: true, inputmode: 'email', placeholder: 'seu@email.com' });
    const p1 = h('input', { type: 'password', autocomplete: 'new-password', minlength: 8, required: true, placeholder: 'mínimo 8 caracteres' });
    const p2 = h('input', { type: 'password', autocomplete: 'new-password', minlength: 8, required: true });
    const err = h('p.form-error');
    const btn = h('button.btn.btn-primary.btn-block.btn-lg', { type: 'submit' }, 'Criar conta');
    return h('form.form', {
      onsubmit: async (e) => {
        e.preventDefault();
        err.textContent = '';
        if (p1.value !== p2.value) { err.textContent = 'As senhas não conferem.'; return; }
        busy(btn, true, 'Criando…');
        try {
          const r = await signUp(email.value, p1.value);
          if (r.needsConfirmation) {
            card.replaceChildren(brand(), h('div.notice', icon('check'), h('div', h('strong', 'Confirme seu e-mail'),
              h('p', `Enviamos um link para ${email.value.trim()}. Abra o e-mail, toque no link e depois entre com sua senha.`))),
            h('button.btn.btn-primary.btn-block', { type: 'button', onclick: () => { mode = 'login'; draw(); } }, 'Ir para o login'));
            return;
          }
          onLoggedIn?.();
        } catch (ex) {
          err.textContent = ex.message;
        } finally {
          busy(btn, false);
        }
      },
    },
    h('h2', 'Criar minha conta'),
    h('p.muted.small', 'Depois você vai precisar do código da família (peça no grupo).'),
    h('label.field', h('span', 'E-mail'), email),
    h('label.field', h('span', 'Senha'), p1),
    h('label.field', h('span', 'Repita a senha'), p2),
    err, btn,
    h('button.btn.btn-link', { type: 'button', onclick: () => { mode = 'login'; draw(); } }, 'Já tenho conta'));
  };

  const forgotForm = () => {
    const email = h('input', { type: 'email', required: true, autocomplete: 'username', placeholder: 'seu@email.com' });
    const err = h('p.form-error');
    const btn = h('button.btn.btn-primary.btn-block', { type: 'submit' }, 'Enviar link de recuperação');
    return h('form.form', {
      onsubmit: async (e) => {
        e.preventDefault();
        err.textContent = '';
        busy(btn, true, 'Enviando…');
        try {
          await requestPasswordReset(email.value);
          toast('Se o e-mail estiver cadastrado, você receberá um link para criar uma nova senha.', 'success', 6000);
          mode = 'login';
          draw();
        } catch (ex) {
          err.textContent = ex.message;
        } finally {
          busy(btn, false);
        }
      },
    },
    h('p', 'Informe seu e-mail. Enviaremos um link para você criar uma nova senha.'),
    h('label.field', h('span', 'E-mail'), email), err, btn,
    h('button.btn.btn-link', { type: 'button', onclick: () => { mode = 'login'; draw(); } }, 'Voltar'));
  };

  draw();
  return h('main.login-screen', card, footer());
}

export function renderSetPassword({ kind, onDone }) {
  const p1 = h('input', { type: 'password', autocomplete: 'new-password', minlength: 8, required: true });
  const p2 = h('input', { type: 'password', autocomplete: 'new-password', minlength: 8, required: true });
  const err = h('p.form-error');
  const btn = h('button.btn.btn-primary.btn-block.btn-lg', { type: 'submit' }, 'Salvar senha');
  return h('main.login-screen', h('div.login-card', brand(),
    h('form.form', {
      onsubmit: async (e) => {
        e.preventDefault();
        err.textContent = '';
        if (p1.value !== p2.value) { err.textContent = 'As senhas não conferem.'; return; }
        busy(btn, true, 'Salvando…');
        try {
          await setNewPassword(p1.value);
          toast('Senha definida com sucesso!', 'success');
          onDone?.();
        } catch (ex) {
          err.textContent = ex.message;
        } finally {
          busy(btn, false);
        }
      },
    },
    h('h2', kind === 'invite' ? 'Bem-vindo(a)! Crie sua senha' : 'Criar nova senha'),
    h('label.field', h('span', 'Nova senha (mínimo 8 caracteres)'), p1),
    h('label.field', h('span', 'Repita a nova senha'), p2), err, btn)), footer());
}

export function renderPendingAccount({ email, profile, onLogout, onRetry, onJoined }) {
  const card = h('div.login-card');
  const actions = () => h('div.stack',
    h('button.btn.btn-ghost.btn-block', { type: 'button', onclick: onLogout }, icon('logout'), 'Sair'));

  // Conta desativada pelo administrador (já teve participante): não pode reentrar sozinha.
  if (profile?.participant_id && !profile.active) {
    card.append(brand(), h('div.notice', icon('shield'), h('div', h('strong', 'Conta desativada'),
      h('p', `A conta ${email || ''} foi desativada pelo administrador. Fale com ele para reativar.`))),
    h('button.btn.btn-primary.btn-block', { type: 'button', onclick: onRetry }, icon('refresh'), 'Verificar novamente'), actions());
    return h('main.login-screen', card, footer());
  }

  let code = '';
  const stepCode = () => {
    const input = h('input.input-lg', { type: 'text', autocomplete: 'off', autocapitalize: 'characters', required: true, placeholder: 'Código da família' });
    const err = h('p.form-error');
    const btn = h('button.btn.btn-primary.btn-block.btn-lg', { type: 'submit' }, 'Continuar');
    card.replaceChildren(brand(), h('form.form', {
      onsubmit: async (e) => {
        e.preventDefault();
        err.textContent = '';
        busy(btn, true, 'Verificando…');
        try {
          const people = await listUnlinked(input.value);
          code = input.value;
          stepName(people);
        } catch (ex) { err.textContent = ex.message; } finally { busy(btn, false); }
      },
    },
    h('h2', 'Quase lá!'),
    h('p', 'Digite o código da família que foi enviado no grupo.'),
    input, err, btn), actions());
  };

  const stepName = (people) => {
    let chosen = null;
    const err = h('p.form-error');
    const other = h('input', { type: 'text', maxlength: 60, placeholder: 'Seu nome', hidden: true });
    const grid = h('div.chip-grid');
    const drawChips = () => grid.replaceChildren(
      ...people.map((p) => participantChip({ ...p, active: true }, { selected: chosen === p.id, onClick: () => { chosen = p.id; other.hidden = true; drawChips(); } })),
      h(`button.chip${chosen === 'novo' ? '.selected' : ''}`, { type: 'button', onclick: () => { chosen = 'novo'; other.hidden = false; drawChips(); other.focus(); } },
        icon('plus'), h('span.chip-name', 'Não estou na lista')));
    drawChips();
    const btn = h('button.btn.btn-primary.btn-block.btn-lg', { type: 'button' }, 'Entrar na família');
    btn.addEventListener('click', async () => {
      err.textContent = '';
      if (!chosen) { err.textContent = 'Toque no seu nome.'; return; }
      if (chosen === 'novo' && other.value.trim().length < 2) { err.textContent = 'Digite seu nome.'; return; }
      busy(btn, true, 'Entrando…');
      try {
        await joinFamily(code, chosen === 'novo' ? null : chosen, chosen === 'novo' ? other.value.trim() : null);
        onJoined?.();
      } catch (ex) { err.textContent = ex.message; busy(btn, false); }
    });
    card.replaceChildren(brand(), h('div.form',
      h('h2', 'Quem é você?'),
      h('p.muted', 'Toque no seu nome. Se não estiver na lista, cadastre-se com um nome novo.'),
      grid, other, err, btn), actions());
  };

  stepCode();
  return h('main.login-screen', card, footer());
}
