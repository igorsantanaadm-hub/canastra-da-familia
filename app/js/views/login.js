import { h, icon, toast, busy } from '../ui.js';
import { login, requestPasswordReset, setNewPassword } from '../auth.js';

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
    card.replaceChildren(brand(), mode === 'login' ? loginForm() : forgotForm());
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
    h('p.muted.small.center', 'As contas são criadas pelo administrador da família.'));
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

export function renderPendingAccount({ email, onLogout, onRetry }) {
  return h('main.login-screen', h('div.login-card', brand(),
    h('div.notice', icon('shield'), h('div',
      h('strong', 'Conta aguardando liberação'),
      h('p', `A conta ${email || ''} ainda não foi liberada ou está desativada. Peça ao administrador para ativá-la e vinculá-la ao seu nome.`))),
    h('div.stack',
      h('button.btn.btn-primary.btn-block', { type: 'button', onclick: onRetry }, icon('refresh'), 'Verificar novamente'),
      h('button.btn.btn-ghost.btn-block', { type: 'button', onclick: onLogout }, icon('logout'), 'Sair'))), footer());
}
