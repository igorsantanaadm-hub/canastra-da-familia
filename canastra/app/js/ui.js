// Utilitários de interface: criação de elementos, ícones, avatares, diálogos e avisos.
import { initials, colorFor } from './format.js';

/** Cria elementos: h('div.card#id', { onclick, class, ... }, ...filhos) */
export function h(tag, props, ...children) {
  if (props === null || typeof props !== 'object' || props instanceof Node || Array.isArray(props)) {
    children.unshift(props);
    props = {};
  }
  const [, name = 'div', rest = ''] = tag.match(/^([a-z0-9-]*)(.*)$/i);
  const el = document.createElement(name || 'div');
  for (const part of rest.match(/[.#][^.#]+/g) || []) {
    if (part[0] === '.') el.classList.add(part.slice(1));
    else el.id = part.slice(1);
  }
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'class') el.className += (el.className ? ' ' : '') + v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k === 'html') el.innerHTML = v;
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k in el && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  append(el, children);
  return el;
}

/** Substitui o conteúdo de um elemento ignorando valores nulos/falsos. */
export function fill(el, ...children) {
  el.replaceChildren();
  append(el, children);
  return el;
}

function append(el, children) {
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}

const ICONS = {
  home: '<path d="M3 11.5 12 4l9 7.5"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/>',
  trophy: '<path d="M8 4h8v5a4 4 0 0 1-8 0V4Z"/><path d="M16 5h3v2a3 3 0 0 1-3 3M8 5H5v2a3 3 0 0 0 3 3"/><path d="M12 13v4M8 21h8M9 17h6"/>',
  cards: '<rect x="3" y="6" width="11" height="15" rx="2"/><path d="M9 3h10a2 2 0 0 1 2 2v12"/><path d="M8.5 11.5 7 14l1.5 2.5L10 14z"/>',
  chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><circle cx="17" cy="9" r="2.5"/><path d="M16 14.2a5 5 0 0 1 6 4.8"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  flag: '<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>',
  stop: '<circle cx="12" cy="12" r="9"/><path d="M9 9h6v6H9z"/>',
  equal: '<path d="M6 9h12M6 15h12"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16v4Z"/><path d="M14 6l4 4"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  moon: '<path d="M20 14.5A8 8 0 1 1 9.5 4 6.5 6.5 0 0 0 20 14.5Z"/>',
  download: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
  upload: '<path d="M12 20V9M7 14l5-5 5 5M5 4h14"/>',
  cloud: '<path d="M7 18a4.5 4.5 0 0 1-.5-9A6 6 0 0 1 18 9.5a4 4 0 0 1-.5 8.5H7Z"/>',
  cloudOff: '<path d="M3 3l18 18"/><path d="M8.5 6.6A6 6 0 0 1 18 9.5a4 4 0 0 1 2 7.2M17 18H7a4.5 4.5 0 0 1-1.6-8.7"/>',
  sync: '<path d="M20 11a8 8 0 0 0-14.6-4.5L4 8M4 13a8 8 0 0 0 14.6 4.5L20 16"/><path d="M4 4v4h4M20 20v-4h-4"/>',
  alert: '<path d="M12 3 2 20h20L12 3Z"/><path d="M12 10v4M12 17h.01"/>',
  logout: '<path d="M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M17 6l3 3M15 8l2 2"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  filter: '<path d="M3 5h18l-7 8v6l-4 2v-8L3 5Z"/>',
  swords: '<path d="M14.5 17.5 3 6V3h3l11.5 11.5M13 19l6-6M16 16l4 4M9.5 6.5 21 18M21 3v3l-4 4"/>',
  shield: '<path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6l-8-3Z"/>',
  printer: '<path d="M6 9V3h12v6M6 18H4v-7h16v7h-2"/><rect x="6" y="14" width="12" height="7"/>',
  refresh: '<path d="M20 12a8 8 0 1 1-2.3-5.7L20 8.5M20 3v5.5h-5.5"/>',
  spade: '<path d="M12 3C8 8 4 10.5 4 14a4 4 0 0 0 7 2.6L10 21h4l-1-4.4A4 4 0 0 0 20 14c0-3.5-4-6-8-11Z"/>',
};

export function icon(name, cls = '') {
  const span = document.createElement('span');
  span.className = `icon ${cls}`.trim();
  span.setAttribute('aria-hidden', 'true');
  span.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICONS[name] || ''}</svg>`;
  return span;
}

export function avatar(p, size = 'md') {
  const el = h(`span.avatar.avatar-${size}`, { title: p?.name || '', style: { background: colorFor(p?.id) } }, initials(p?.name || '?'));
  if (p?.photo_url) {
    const img = h('img', { src: p.photo_url, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' });
    img.onerror = () => img.remove();
    el.append(img);
  }
  if (p && p.active === false) el.classList.add('inactive');
  return el;
}

export function avatarStack(ps, size = 'sm') {
  return h('span.avatar-stack', ps.map((p) => avatar(p, size)));
}

// ---------------------------------------------------------------------
// Avisos (toast)
// ---------------------------------------------------------------------

export function toast(message, kind = 'info', ms = 3200) {
  let box = document.getElementById('toasts');
  if (!box) {
    box = h('div#toasts', { 'aria-live': 'polite' });
    document.body.append(box);
  }
  const t = h(`div.toast.toast-${kind}`, { role: kind === 'error' ? 'alert' : 'status' }, message);
  box.append(t);
  setTimeout(() => { t.classList.add('hide'); setTimeout(() => t.remove(), 300); }, ms);
}

// ---------------------------------------------------------------------
// Diálogos
// ---------------------------------------------------------------------

/**
 * Abre um diálogo modal. `build(close)` retorna o conteúdo.
 * Retorna uma Promise resolvida com o valor passado a close().
 */
export function modal(build, { title, wide = false } = {}) {
  return new Promise((resolve) => {
    const prevFocus = document.activeElement;
    const backdrop = h('div.modal-backdrop');
    const close = (value) => {
      backdrop.classList.add('hide');
      document.removeEventListener('keydown', onKey);
      setTimeout(() => backdrop.remove(), 180);
      prevFocus?.focus?.();
      resolve(value);
    };
    const onKey = (e) => { if (e.key === 'Escape') close(undefined); };
    const box = h(`div.modal${wide ? '.modal-wide' : ''}`, { role: 'dialog', 'aria-modal': 'true', 'aria-label': title || 'Diálogo' },
      title ? h('div.modal-head', h('h2', title), h('button.icon-btn', { type: 'button', 'aria-label': 'Fechar', onclick: () => close(undefined) }, icon('x'))) : null,
      h('div.modal-body', build(close)));
    backdrop.append(box);
    backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(undefined); });
    document.addEventListener('keydown', onKey);
    document.body.append(backdrop);
    requestAnimationFrame(() => {
      const f = box.querySelector('[autofocus], input, textarea, select, .btn-primary');
      f?.focus?.();
    });
  });
}

export function confirmDialog({ title = 'Confirmar', message, confirmText = 'Confirmar', cancelText = 'Cancelar', danger = false, details = null }) {
  return modal((close) => [
    message ? h('p', message) : null,
    details,
    h('div.modal-actions',
      h('button.btn.btn-ghost', { type: 'button', onclick: () => close(false) }, cancelText),
      h(`button.btn.${danger ? 'btn-danger' : 'btn-primary'}`, { type: 'button', onclick: () => close(true) }, confirmText)),
  ], { title }).then((v) => v === true);
}

/** Pergunta com campo de texto opcional. Retorna o texto (ou null se cancelado). */
export function promptDialog({ title, message, label = 'Motivo (opcional)', confirmText = 'Confirmar', danger = false, required = false, details = null }) {
  return modal((close) => {
    const ta = h('textarea', { rows: 3, maxlength: 500, placeholder: required ? 'Obrigatório' : 'Opcional' });
    const err = h('p.form-error');
    return [
      message ? h('p', message) : null,
      details,
      h('label.field', h('span', label), ta),
      err,
      h('div.modal-actions',
        h('button.btn.btn-ghost', { type: 'button', onclick: () => close(null) }, 'Cancelar'),
        h(`button.btn.${danger ? 'btn-danger' : 'btn-primary'}`, {
          type: 'button',
          onclick: () => {
            if (required && !ta.value.trim()) { err.textContent = 'Preencha este campo.'; return; }
            close(ta.value.trim());
          },
        }, confirmText)),
    ];
  }, { title }).then((v) => (v === undefined ? null : v));
}

export function emptyState(text, action) {
  return h('div.empty', icon('spade', 'icon-xl'), h('p', text), action || null);
}

export function sectionTitle(text, extra) {
  return h('div.section-title', h('h2', text), extra || null);
}

export function busy(btn, on, label) {
  if (!btn) return;
  if (on) {
    btn.dataset.label = btn.innerHTML;
    btn.disabled = true;
    btn.classList.add('loading');
    if (label) btn.textContent = label;
  } else {
    btn.disabled = false;
    btn.classList.remove('loading');
    if (btn.dataset.label) btn.innerHTML = btn.dataset.label;
  }
}

export function download(filename, content, type = 'text/plain;charset=utf-8') {
  const blob = content instanceof Blob ? content : new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: filename });
  document.body.append(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 1000);
}
