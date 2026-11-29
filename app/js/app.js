// Inicialização, navegação e estrutura da interface.
import { h, icon } from './ui.js';
import { state, subscribe, reload, runSync, startAutoSync, isAdmin } from './store.js';
import { syncIndicator } from './components.js';
import { applyTheme } from './theme.js';
import { isConfigured, sb } from './remote.js';
import { CONFIG } from './config.js';
import { detectAuthLinkType, restoreSession, logout } from './auth.js';
import * as loginView from './views/login.js';
import * as home from './views/home.js';
import * as newMatch from './views/newMatch.js';
import * as scoreboard from './views/scoreboard.js';
import * as matchesView from './views/matches.js';
import * as matchDetail from './views/matchDetail.js';
import * as ranking from './views/ranking.js';
import * as statsView from './views/stats.js';
import * as family from './views/family.js';
import * as syncView from './views/syncView.js';

const app = document.getElementById('app');

const ROUTES = [
  [/^\/?(inicio)?$/, home, () => ({}), 'inicio'],
  [/^\/nova$/, newMatch, () => ({}), 'inicio'],
  [/^\/placar\/([\w-]+)$/, scoreboard, (m) => ({ id: m[1] }), 'partidas'],
  [/^\/partida\/([\w-]+)$/, matchDetail, (m) => ({ id: m[1] }), 'partidas'],
  [/^\/partidas$/, matchesView, () => ({}), 'partidas'],
  [/^\/ranking$/, ranking, () => ({}), 'ranking'],
  [/^\/estatisticas(?:\/(\w+))?$/, statsView, (m) => ({ tab: m[1] }), 'estatisticas'],
  [/^\/familia(?:\/(\w+))?$/, family, (m) => ({ tab: m[1] }), 'familia'],
  [/^\/sincronizacao$/, syncView, () => ({}), null],
];

const NAV = [
  ['inicio', 'Início', 'home'],
  ['ranking', 'Ranking', 'trophy'],
  ['partidas', 'Partidas', 'cards'],
  ['estatisticas', 'Estatísticas', 'chart'],
  ['familia', 'Família', 'users'],
];

let shell = null;
let current = null; // { mod, params, path, sig }

function parseRoute() {
  const path = location.hash.replace(/^#/, '') || '/inicio';
  for (const [re, mod, params, nav] of ROUTES) {
    const m = path.match(re);
    if (m) return { mod, params: params(m), nav, path };
  }
  return { mod: home, params: {}, nav: 'inicio', path: '/inicio' };
}

function buildShell() {
  const header = h('header.topbar',
    h('a.brand', { href: '#/inicio', 'aria-label': 'Início' }, h('img', { src: 'icons/icon.svg', alt: '' }), h('span', 'Canastra da Família')),
    h('div#sync-slot'));
  const main = h('main#view', { tabindex: '-1' });
  const nav = h('nav.bottom-nav', { 'aria-label': 'Navegação principal' },
    NAV.map(([k, label, ic]) => h('a.nav-item', { href: `#/${k}`, dataset: { nav: k } }, icon(ic), h('span', label))));
  const footer = h('footer.app-footer', 'Desenvolvido por Igor Santana');
  app.replaceChildren(header, h('div.content', main, footer), nav);
  return { main, nav, slot: header.querySelector('#sync-slot') };
}

function dataSignature() {
  let maxU = '';
  for (const m of state.matches) if ((m.updated_at || '') > maxU) maxU = m.updated_at;
  return [state.matches.length, maxU, state.participants.map((p) => `${p.id}${p.active}${p.name}${p.photo_url || ''}`).join(),
    state.queue.map((q) => q.id + q.state + q.rev).join(), state.profile?.role, state.profile?.active, state.profile?.participant_id].join('#');
}

function renderRoute(force = true) {
  const r = parseRoute();
  const sig = dataSignature();
  if (!force && current && current.path === r.path) {
    // Atualização de dados: re-renderiza apenas telas "vivas" e sem diálogo aberto.
    if (r.mod.live === false || current.sig === sig || document.querySelector('.modal-backdrop')) return;
    const y = window.scrollY;
    current.sig = sig;
    shell.main.replaceChildren(r.mod.render(r.params));
    window.scrollTo(0, y);
    return;
  }
  current = { ...r, sig };
  const el = r.mod.render(r.params);
  el.classList?.add('enter');
  shell.main.replaceChildren(el);
  for (const a of shell.nav.querySelectorAll('.nav-item')) {
    const on = a.dataset.nav === r.nav;
    a.classList.toggle('active', on);
    if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
  window.scrollTo(0, 0);
  shell.main.focus({ preventScroll: true });
}

function updateChrome() {
  shell.slot.replaceChildren(syncIndicator());
  document.body.classList.toggle('is-offline', !state.online);
  document.body.classList.toggle('is-admin', isAdmin());
}

async function startApp() {
  // Sem perfil liberado (ou desativado): aguarda o administrador.
  if (!state.profile || !state.profile.active) return showPending();
  shell = buildShell();
  await reload();
  updateChrome();
  renderRoute(true);
  subscribe(() => {
    updateChrome();
    if (state.inactive) { state.inactive = false; showPending(); return; }
    renderRoute(false);
  });
  window.addEventListener('hashchange', () => renderRoute(true));
  startAutoSync();
  runSync();
}

function showPending() {
  app.replaceChildren(loginView.renderPendingAccount({
    email: state.user?.email,
    profile: state.profile,
    onJoined: () => { location.hash = '#/inicio'; location.reload(); },
    onLogout: async () => { await logout(); location.reload(); },
    onRetry: () => location.reload(),
  }));
}

function keyLooksSecret(key) {
  if (/^sb_secret_/i.test(key)) return true;
  try {
    const payload = JSON.parse(atob(key.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    return payload.role === 'service_role';
  } catch { return false; }
}

async function boot() {
  applyTheme();
  matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => applyTheme());
  registerServiceWorker();

  if (!isConfigured()) { app.replaceChildren(loginView.renderNotConfigured()); return; }
  if (keyLooksSecret(CONFIG.SUPABASE_ANON_KEY)) {
    app.replaceChildren(h('main.login-screen', h('div.login-card', h('div.notice.notice-error', icon('alert'),
      h('div', h('strong', 'Chave secreta detectada!'), h('p', 'O arquivo js/config.js contém a chave service_role/secret. Remova-a imediatamente, gere uma nova no Supabase e use apenas a chave pública (anon/publishable).'))))));
    return;
  }

  const linkType = detectAuthLinkType();
  sb().auth.onAuthStateChange((event) => {
    if (event === 'SIGNED_OUT' && state.user) location.reload();
    if (event === 'PASSWORD_RECOVERY') showSetPassword('recovery');
  });

  const session = await restoreSession();
  if (linkType && typeof linkType === 'object' && linkType.error) {
    app.replaceChildren(loginView.renderLogin({ onLoggedIn: () => location.reload(), message: `Link inválido ou expirado: ${linkType.error}` }));
    return;
  }
  if (!session) {
    app.replaceChildren(loginView.renderLogin({ onLoggedIn: () => { location.hash = '#/inicio'; startApp(); } }));
    return;
  }
  if (linkType === 'recovery' || linkType === 'invite') { showSetPassword(linkType); return; }
  if (/access_token=/.test(location.hash)) history.replaceState(null, '', location.pathname + '#/inicio');
  startApp();
}

function showSetPassword(kind) {
  app.replaceChildren(loginView.renderSetPassword({
    kind,
    onDone: () => { history.replaceState(null, '', location.pathname + '#/inicio'); location.reload(); },
  }));
}

// ---------------------------------------------------------------------
// Service Worker (offline + aviso de nova versão)
// ---------------------------------------------------------------------
function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  window.addEventListener('load', async () => {
    try {
      // Só recarrega quando uma versão nova substitui outra (não na 1ª instalação).
      const hadController = !!navigator.serviceWorker.controller;
      const reg = await navigator.serviceWorker.register('sw.js');
      const offer = (worker) => {
        const bar = h('div.update-bar', h('span', 'Nova versão disponível.'),
          h('button.btn.btn-gold.btn-sm', { type: 'button', onclick: () => worker.postMessage({ type: 'SKIP_WAITING' }) }, 'Atualizar'));
        document.body.append(bar);
      };
      if (reg.waiting && navigator.serviceWorker.controller) offer(reg.waiting);
      reg.addEventListener('updatefound', () => {
        const w = reg.installing;
        w?.addEventListener('statechange', () => {
          if (w.state === 'installed' && navigator.serviceWorker.controller) offer(w);
        });
      });
      let reloading = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (reloading || !hadController) return;
        reloading = true;
        location.reload();
      });
      setInterval(() => reg.update().catch(() => {}), 60 * 60 * 1000);
    } catch (e) {
      console.warn('Service worker não registrado:', e);
    }
  });
}

boot().catch((e) => {
  console.error(e);
  app.replaceChildren(h('main.login-screen', h('div.login-card', h('div.notice.notice-error', icon('alert'), h('div', h('strong', 'Erro ao iniciar'), h('p', e.message || String(e)))))));
});
