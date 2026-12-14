// Exportações (CSV, relatório para PDF), backup e restauração.
import { h, download, toast } from './ui.js';
import { state, participant, liveMatches, isAdmin } from './store.js';
import { situationOf, SITUATION_LABEL, validateMatch, fmtInt } from './rules.js';
import { fmtDateTime, fmtPct, fmtNum, dayKey } from './format.js';
import { generalStats, individualStats, teamStats, SORTS } from './stats.js';
import * as remote from './remote.js';

const today = () => dayKey(new Date().toISOString());

function csv(rows) {
  const esc = (v) => {
    const s = v === null || v === undefined ? '' : String(v);
    return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  // Separador ";" e BOM para abrir corretamente no Excel em português.
  return '﻿' + rows.map((r) => r.map(esc).join(';')).join('\r\n');
}

const names = (ids) => ids.map((id) => participant(id).name).join(' & ');
const winnerText = (m) => (m.status !== 'finalizada' ? '' : m.winner ? `Equipe ${m.winner}` : 'Empate');

export function exportMatchesCsv(list) {
  const rows = [['Data/hora', 'Modalidade', 'Equipe A', 'Pontos A', 'Equipe B', 'Pontos B', 'Vencedor', 'Vencedores', 'Situação', 'Equipe desistente', 'Motivo', 'Meta', 'Registrado por', 'Última alteração por', 'Última alteração em', 'ID']];
  for (const m of list) {
    rows.push([
      fmtDateTime(m.ended_at || m.started_at), m.mode, names(m.team_a), m.score_a, names(m.team_b), m.score_b,
      winnerText(m), m.winner ? names(m.winner === 'A' ? m.team_a : m.team_b) : '',
      SITUATION_LABEL[situationOf(m)], m.forfeit_team ? `Equipe ${m.forfeit_team}` : '', m.end_reason || '',
      m.target, m.created_by_name || '', m.updated_by_name || '', fmtDateTime(m.updated_at), m.id,
    ]);
  }
  download(`canastra-partidas-${today()}.csv`, csv(rows), 'text/csv;charset=utf-8');
}

export function exportRankingCsv(rows, tab) {
  const isInd = tab === 'individual';
  const head = [isInd ? 'Participante' : 'Equipe', 'Partidas', 'Vitórias', 'Derrotas', 'Empates', 'Vitórias normais', 'Vitórias por desistência', 'Derrotas por desistência', 'Encerramentos extraordinários', '% vitórias', 'Aproveitamento', 'Pontos acumulados', 'Média de pontos', 'Maior pontuação', 'Sequência atual', 'Maior sequência'];
  const out = [head];
  rows.forEach((r) => out.push([
    r.participant ? r.participant.name : names(r.ids), r.games, r.wins, r.losses, r.draws, r.normalWins, r.forfeitWins, r.forfeitLosses,
    r.extraordinary, fmtNum(r.winRate, 1), fmtNum(r.performance, 1), r.points, fmtNum(r.avgPoints, 1), r.best ?? '', r.streak, r.bestStreak,
  ]));
  download(`canastra-ranking-${tab}-${today()}.csv`, csv(out), 'text/csv;charset=utf-8');
}

// ---------------------------------------------------------------------
// Relatórios para impressão / "Salvar como PDF"
// ---------------------------------------------------------------------

function printReport(title, subtitle, content) {
  let root = document.getElementById('print-root');
  if (!root) { root = h('div#print-root'); document.body.append(root); }
  root.replaceChildren(h('div.report',
    h('header.report-head', h('img', { src: 'icons/icon.svg', alt: '' }), h('div', h('h1', title), h('p', subtitle))),
    content,
    h('footer.report-foot', `Canastra da Família · gerado em ${fmtDateTime(new Date().toISOString())} · Desenvolvido por Igor Santana`)));
  document.body.classList.add('printing');
  const after = () => { document.body.classList.remove('printing'); window.removeEventListener('afterprint', after); };
  window.addEventListener('afterprint', after);
  setTimeout(() => window.print(), 100);
}

const table = (head, rows) => h('table.report-table', h('thead', h('tr', head.map((c) => h('th', c)))), h('tbody', rows.map((r) => h('tr', r.map((c) => h('td', c))))));

export function printMatches(list) {
  printReport('Histórico de partidas', `${list.length} partida(s)`, table(
    ['Data', 'Equipe A', 'Pts', 'Equipe B', 'Pts', 'Resultado', 'Situação', 'Registro'],
    list.map((m) => [fmtDateTime(m.ended_at || m.started_at), names(m.team_a), fmtInt(m.score_a), names(m.team_b), fmtInt(m.score_b), winnerText(m), SITUATION_LABEL[situationOf(m)], m.created_by_name || '']),
  ));
}

export function printRanking(rows, tab, sortLabel) {
  const label = { individual: 'Ranking individual', duplas: 'Ranking de duplas', trios: 'Ranking de trios' }[tab];
  printReport(label, `Ordenado por ${sortLabel}`, table(
    ['#', tab === 'individual' ? 'Participante' : 'Equipe', 'J', 'V', 'D', 'E', '% Vit.', 'Aprov.', 'Pontos', 'Média'],
    rows.map((r, i) => [i + 1, r.participant ? r.participant.name : names(r.ids), r.games, r.wins, r.losses, r.draws, fmtPct(r.winRate), fmtPct(r.performance), fmtInt(r.points), fmtNum(r.avgPoints)]),
  ));
}

export function printStats() {
  const matches = liveMatches();
  const g = generalStats(matches, state.participants);
  const ind = individualStats(matches, state.participants).filter((r) => r.games).sort(SORTS.wins);
  const teams = teamStats(matches).filter((t) => t.games).sort(SORTS.performance).slice(0, 15);
  printReport('Estatísticas da família', `${g.total} partidas finalizadas`, h('div',
    table(['Indicador', 'Valor'], [
      ['Partidas', g.total], ['Com vencedor', g.decided], ['Empates', g.draws],
      ['Vitórias normais', g.normal], ['Desistências', g.forfeits], ['Encerramentos extraordinários', g.extraordinary],
      ['Pontuação média (por equipe)', fmtNum(g.avgPoints)],
      ['Maior pontuação', g.highest ? `${fmtInt(g.highest.score)} (${names(g.highest.side === 'A' ? g.highest.match.team_a : g.highest.match.team_b)})` : '—'],
      ['Maior sequência', g.longestStreak ? `${g.longestStreak.participant.name} (${g.longestStreak.streak})` : '—'],
      ['Mais vitórias', g.mostWins ? `${g.mostWins.participant.name} (${g.mostWins.wins})` : '—'],
      ['Melhor dupla (mín. 3)', g.bestDupla ? `${names(g.bestDupla.ids)} (${fmtPct(g.bestDupla.performance)})` : '—'],
      ['Melhor trio (mín. 3)', g.bestTrio ? `${names(g.bestTrio.ids)} (${fmtPct(g.bestTrio.performance)})` : '—'],
    ]),
    h('h2', 'Individual'),
    table(['Participante', 'J', 'V', 'D', 'E', 'V. normais', 'V. desist.', '% Vit.', 'Aprov.', 'Pontos', 'Média', 'Maior', 'Seq. máx.'],
      ind.map((r) => [r.participant.name, r.games, r.wins, r.losses, r.draws, r.normalWins, r.forfeitWins, fmtPct(r.winRate), fmtPct(r.performance), fmtInt(r.points), fmtNum(r.avgPoints), r.best ?? '—', r.bestStreak])),
    h('h2', 'Duplas e trios'),
    table(['Equipe', 'J', 'V', 'D', 'E', 'Aprov.', 'Média'], teams.map((t) => [names(t.ids), t.games, t.wins, t.losses, t.draws, fmtPct(t.performance), fmtNum(t.avgPoints)]))));
}

// ---------------------------------------------------------------------
// Backup e restauração
// ---------------------------------------------------------------------

const BACKUP_APP = 'canastra-da-familia';
const BACKUP_SCHEMA = 1;

export async function downloadBackup() {
  let participants = state.participants;
  let matches = state.matches.map(({ _local, _localError, ...m }) => m);
  let source = 'aparelho';
  if (navigator.onLine) {
    try {
      participants = await remote.fetchParticipants();
      matches = await remote.fetchMatchesSince(null);
      source = 'servidor';
    } catch (e) {
      toast(`Servidor indisponível; usando os dados deste aparelho (${e.message}).`, 'error', 5000);
    }
  }
  const data = { app: BACKUP_APP, schema: BACKUP_SCHEMA, exported_at: new Date().toISOString(), source, participants, matches };
  download(`canastra-backup-${today()}.json`, JSON.stringify(data, null, 2), 'application/json');
  toast(`Backup gerado com ${matches.length} partidas.`, 'success');
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Lê e valida um arquivo de backup. Lança erro descritivo se inválido. */
export async function readBackupFile(file) {
  if (file.size > 20 * 1024 * 1024) throw new Error('Arquivo grande demais para um backup.');
  let data;
  try { data = JSON.parse(await file.text()); } catch { throw new Error('O arquivo não é um JSON válido.'); }
  return validateBackup(data);
}

export function validateBackup(data) {
  if (!data || data.app !== BACKUP_APP) throw new Error('Este arquivo não é um backup do Canastra da Família.');
  if (data.schema !== BACKUP_SCHEMA) throw new Error(`Versão de backup não suportada (${data.schema}).`);
  if (!Array.isArray(data.participants) || !Array.isArray(data.matches)) throw new Error('Backup incompleto.');
  const pmap = new Map();
  for (const p of data.participants) {
    if (!p || !UUID.test(p.id) || typeof p.name !== 'string' || !p.name.trim() || p.name.length > 60) throw new Error('Backup com participante inválido.');
    pmap.set(p.id, { ...p, active: p.active !== false });
  }
  const names = new Set();
  for (const p of pmap.values()) {
    const k = p.name.trim().toLowerCase();
    if (names.has(k)) throw new Error(`Nome de participante repetido no backup: ${p.name}`);
    names.add(k);
  }
  const ids = new Set();
  data.matches.forEach((m, i) => {
    if (!m || !UUID.test(m.id)) throw new Error(`Partida ${i + 1} com identificador inválido.`);
    if (ids.has(m.id)) throw new Error(`Partida repetida no backup (${m.id}).`);
    ids.add(m.id);
    const errs = validateMatch(m, pmap, { allowInactive: true });
    if (errs.length) throw new Error(`Partida ${i + 1} inválida: ${errs[0]}`);
  });
  return data;
}

/** Restaura (somente admin): atualiza participantes e adiciona partidas ausentes. */
export async function restoreBackup(data) {
  if (!isAdmin()) throw new Error('Somente o administrador pode restaurar backups.');
  if (!navigator.onLine) throw new Error('A restauração exige conexão com a internet.');
  const current = await remote.fetchParticipants();
  for (const p of data.participants) {
    const clash = current.find((c) => c.id !== p.id && c.name.trim().toLowerCase() === p.name.trim().toLowerCase());
    if (clash) throw new Error(`Já existe no servidor outro participante chamado "${p.name}". Renomeie um deles antes de restaurar.`);
  }
  await remote.upsertParticipants(data.participants.map((p) => ({ id: p.id, name: p.name.trim(), active: p.active !== false, photo_url: p.photo_url || null })));
  let inserted = 0;
  const cols = ['id', 'mode', 'team_a', 'team_b', 'score_a', 'score_b', 'target', 'status', 'result_type', 'winner', 'forfeit_team', 'end_reason', 'started_at', 'ended_at', 'deleted', 'delete_reason', 'created_by', 'created_by_name', 'created_at'];
  for (let i = 0; i < data.matches.length; i += 200) {
    const batch = data.matches.slice(i, i + 200).map((m) => Object.fromEntries(cols.map((c) => [c, m[c] ?? (c === 'deleted' ? false : null)])));
    const res = await remote.insertMatchesRaw(batch);
    inserted += res?.length || 0;
  }
  return { participants: data.participants.length, inserted };
}
