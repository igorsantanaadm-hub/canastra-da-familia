// Formatação de datas (America/Sao_Paulo), números e nomes.
export const TZ = 'America/Sao_Paulo';

const dtf = new Intl.DateTimeFormat('pt-BR', { timeZone: TZ, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const df = new Intl.DateTimeFormat('pt-BR', { timeZone: TZ, day: '2-digit', month: '2-digit', year: 'numeric' });
const isoDay = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
const hourF = new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: 'numeric', hourCycle: 'h23' });
const monthF = new Intl.DateTimeFormat('pt-BR', { timeZone: TZ, month: 'short', year: '2-digit' });

export const fmtDateTime = (iso) => (iso ? dtf.format(new Date(iso)).replace(',', ' às') : '—');
export const fmtDate = (iso) => (iso ? df.format(new Date(iso)) : '—');
/** 'YYYY-MM-DD' no fuso de São Paulo. */
export const dayKey = (iso) => isoDay.format(new Date(iso));
export const monthKey = (iso) => dayKey(iso).slice(0, 7);
export const monthLabel = (key) => monthF.format(new Date(`${key}-15T12:00:00Z`)).replace('.', '');

export function greeting(date = new Date()) {
  const h = Number(hourF.format(date));
  if (h >= 5 && h < 12) return 'Bom dia';
  if (h >= 12 && h < 18) return 'Boa tarde';
  return 'Boa noite';
}

/** Converte valor de <input type="datetime-local"> (horário de SP) em ISO UTC. */
export function spLocalToIso(value) {
  if (!value) return null;
  // São Paulo não usa horário de verão desde 2019: UTC-03:00.
  return new Date(`${value}:00-03:00`).toISOString();
}

/** ISO → valor para <input type="datetime-local"> no horário de SP. */
export function isoToSpLocal(iso) {
  if (!iso) return '';
  const d = new Date(Date.parse(iso) - 3 * 3600 * 1000);
  return d.toISOString().slice(0, 16);
}

export const fmtPct = (n) => `${(Math.round(n * 10) / 10).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
export const fmtNum = (n, d = 0) => Number(n || 0).toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d });

export const plural = (n, one, many) => `${Number(n).toLocaleString('pt-BR')} ${n === 1 ? one : many}`;

export function initials(name = '') {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function firstName(name = '') {
  return name.trim().split(/\s+/)[0] || name;
}

const PALETTE = ['#2f7d5b', '#8a6d1f', '#3a6ea5', '#9c4a4a', '#6b5b95', '#2e8b8b', '#a0632b', '#5d7a2f', '#7a4f7a', '#46607a'];
export function colorFor(id = '') {
  let h = 0;
  for (const c of String(id)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return PALETTE[h % PALETTE.length];
}
