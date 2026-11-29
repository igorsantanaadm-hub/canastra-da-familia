// Teste ponta a ponta: node tests/e2e/run.cjs [pasta-de-screenshots]
// Sobe o app num servidor local, simula o Supabase e percorre os fluxos principais,
// inclusive registro offline + sincronização ao reconectar.
const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { createMock, jwt } = require('./mock-supabase.cjs');

const SRC = path.resolve(__dirname, '../../app');
const SHOTS = process.argv[2] || null;
const FAKE_URL = 'https://demo-canastra.supabase.co';

function prepareApp() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'canastra-e2e-'));
  fs.cpSync(SRC, dir, { recursive: true });
  const anon = jwt({ role: 'anon', iss: 'supabase' });
  fs.writeFileSync(path.join(dir, 'js/config.js'), `export const CONFIG = { SUPABASE_URL: '${FAKE_URL}', SUPABASE_ANON_KEY: '${anon}' };\n`);
  return dir;
}

function serve(dir) {
  const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain' };
  const srv = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p.endsWith('/')) p += 'index.html';
    const f = path.join(dir, p);
    if (!f.startsWith(dir) || !fs.existsSync(f)) { res.writeHead(404); return res.end('nf'); }
    res.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-cache' });
    fs.createReadStream(f).pipe(res);
  });
  return new Promise((r) => srv.listen(0, '127.0.0.1', () => r(srv)));
}

const results = [];
async function until(fn, ms = 10000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if (fn()) return true; await new Promise((r) => setTimeout(r, 100)); }
  return false;
}
function check(name, cond, info = '') {
  results.push({ name, ok: !!cond, info });
  console.log(`${cond ? 'OK  ' : 'FAIL'} ${name}${info ? ` — ${info}` : ''}`);
}

(async () => {
  const dir = prepareApp();
  const srv = await serve(dir);
  const base = `http://127.0.0.1:${srv.address().port}/`;
  const mock = createMock();
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: SHOTS ? 2 : 1, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo', serviceWorkers: 'allow' });
  await ctx.route(`${FAKE_URL}/**`, (route) => mock.handle(route));
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|ERR_INTERNET_DISCONNECTED|net::/.test(m.text())) errors.push(m.text()); });
  const shot = async (name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: false }); };
  const P = (name) => mock.state.db.participants.find((p) => p.name === name);

  try {
    // 1. Login
    await page.goto(base);
    await page.waitForSelector('.login-card');
    check('tela de login exibida', await page.isVisible('text=Entrar'));
    check('rodapé com crédito', await page.isVisible('text=Desenvolvido por Igor Santana'));
    await shot('01-login');
    await page.fill('input[type=email]', 'igor@familia.test');
    await page.fill('input[type=password]', 'errada');
    await page.click('button:has-text("Entrar")');
    await page.waitForSelector('text=E-mail ou senha incorretos.');
    check('senha errada rejeitada', true);
    await page.fill('input[type=password]', 'senha123');
    await page.click('button:has-text("Entrar")');
    await page.waitForSelector('.hero');
    await page.waitForSelector('.sync-ok', { timeout: 8000 });
    check('início com saudação', (await page.textContent('.hero')).includes('Igor'));
    check('indicador sincronizado', await page.isVisible('.sync-ok'));
    await shot('02-inicio-vazio');

    // 2. Nova partida (duplas)
    await page.click('a:has-text("Nova partida")');
    await page.click('.mode-card:has-text("Duplas")');
    await shot('03-equipe-a');
    await page.click('.chip:has-text("Igor")');
    await page.click('.chip:has-text("Laís")');
    check('limite de 2 na dupla', await page.isDisabled('.chip:has-text("Leonardo")'));
    await page.click('button:has-text("Continuar")');
    check('jogador da Equipe A bloqueado na B', await page.isDisabled('.chip:has-text("Igor")'));
    await page.click('.chip:has-text("Anddré")');
    await page.click('.chip:has-text("Fernando")');
    await page.click('button:has-text("Continuar")');
    await shot('04-conferir');
    await page.click('button:has-text("Registrar resultado")');
    await page.waitForSelector('.team-cards');
    check('rascunho não é salvo antes do resultado', mock.state.db.matches.length === 0);
    const inputs = page.locator('.score-input');
    await inputs.nth(0).fill('3100');
    await inputs.nth(1).fill('2100');
    await page.waitForTimeout(300);
    check('botão de vitória normal liberado', await page.isVisible('button:has-text("Registrar: vitória da Equipe A")'));
    await shot('05-resultado');
    await page.click('button:has-text("Registrar: vitória da Equipe A")');
    await shot('06-confirmar');
    await page.click('.modal button:has-text("Confirmar vitória")');
    await page.waitForSelector('.match-detail');
    await page.waitForFunction(() => document.querySelector('.sync-indicator')?.classList.contains('sync-ok'), null, { timeout: 8000 });
    const m1 = mock.state.db.matches[0];
    check('partida 1 gravada no servidor', m1 && m1.status === 'finalizada' && m1.winner === 'A' && m1.score_a === 3100, JSON.stringify(m1 && { s: m1.status, w: m1.winner, a: m1.score_a, b: m1.score_b }));
    check('registrado por Igor', m1?.created_by_name === 'Igor');
    await shot('07-detalhes');

    // 3. Trio com encerramento extraordinário (empate)
    await page.goto(base + '#/nova');
    await page.click('.mode-card:has-text("Trios")');
    for (const n of ['Igor', 'Giovana Irina', 'Leonardo']) await page.click(`.chip:has-text("${n}")`);
    await page.click('button:has-text("Continuar")');
    for (const n of ['Sandra Mesquita', 'Izadora Azmynne', 'Anddré']) await page.click(`.chip:has-text("${n}")`);
    await page.click('button:has-text("Continuar")');
    await page.click('button:has-text("Registrar resultado")');
    await page.waitForSelector('.team-cards');
    await page.locator('.score-input').nth(0).fill('1500');
    await page.locator('.score-input').nth(1).fill('1500');
    await page.click('button:has-text("Registrar empate")');
    await page.fill('.modal textarea', 'Acabou o tempo');
    await page.click('.modal button:has-text("Registrar empate")');
    await page.waitForSelector('.match-detail');
    await page.waitForFunction(() => document.querySelector('.sync-indicator')?.classList.contains('sync-ok'), null, { timeout: 8000 });
    const m2 = mock.state.db.matches.find((m) => m.mode === 'trios');
    check('empate de trio gravado', m2 && m2.result_type === 'extraordinario' && m2.winner === null && m2.end_reason === 'Acabou o tempo');

    // 4. OFFLINE: nova partida com desistência
    await ctx.setOffline(true);
    mock.state.offline = true;
    await page.evaluate(() => window.dispatchEvent(new Event('offline')));
    await page.goto(base + '#/nova').catch(() => {});
    await page.waitForSelector('.mode-card');
    check('app abre offline (service worker)', true);
    await page.click('.mode-card:has-text("Duplas")');
    await page.click('.chip:has-text("Sandra Mesquita")');
    await page.click('.chip:has-text("Leonardo")');
    await page.click('button:has-text("Continuar")');
    await page.click('.chip:has-text("Giovana Irina")');
    await page.click('.chip:has-text("Izadora Azmynne")');
    await page.click('button:has-text("Continuar")');
    await page.click('button:has-text("Registrar resultado")');
    await page.waitForSelector('.team-cards');
    await page.locator('.score-input').nth(0).fill('900');
    await page.locator('.score-input').nth(1).fill('1700');
    await page.click('button:has-text("Registrar desistência")');
    await page.click('.modal .pick-team:has-text("Equipe A")');
    await page.fill('.modal textarea', 'Precisaram sair');
    await page.click('.modal button:has-text("Registrar desistência")');
    await page.click('.modal button:has-text("Confirmar")');
    await page.waitForSelector('.match-detail');
    await page.waitForSelector('.sync-offline');
    const label = await page.textContent('.sync-indicator');
    check('indicador offline com pendência', /Offline · 1 aguardando/.test(label), label);
    check('servidor ainda sem a partida offline', mock.state.db.matches.length === 2);
    await shot('08-offline-pendente');

    // Recarrega sem internet: sessão e dados locais continuam
    await page.evaluate(() => { location.hash = '#/inicio'; });
    await page.reload().catch(() => {});
    await page.waitForSelector('.hero', { timeout: 10000 });
    check('recarregar offline mantém sessão', (await page.textContent('.hero')).includes('Igor'));
    await page.goto(base + '#/sincronizacao').catch(() => {});
    await page.waitForSelector('.sync-view');
    check('lista de pendentes mostra a partida', await page.isVisible('.queue-card'));
    await shot('09-pendentes');

    // 5. Conexão volta → sincroniza
    mock.state.offline = false;
    await ctx.setOffline(false);
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await page.waitForFunction(() => document.querySelector('.sync-indicator')?.classList.contains('sync-ok'), null, { timeout: 10000 });
    const m3 = mock.state.db.matches.find((m) => m.result_type === 'desistencia');
    check('partida offline sincronizada', mock.state.db.matches.length === 3 && m3 && m3.forfeit_team === 'A' && m3.winner === 'B' && m3.score_a === 900);
    check('sem duplicidade após sincronizar', new Set(mock.state.db.matches.map((m) => m.id)).size === 3);

    // 6. Partida registrada por outro familiar aparece aqui
    const gi = mock.state.users[1];
    mock.state.db.matches.push({
      id: '99999999-0000-4000-8000-000000000001', mode: 'duplas', team_a: [P('Giovana Irina').id, P('Fernando').id], team_b: [P('Laís').id, P('Leonardo').id],
      score_a: 3020, score_b: 2500, target: 3000, status: 'finalizada', result_type: 'normal', winner: 'A', forfeit_team: null, end_reason: null,
      started_at: new Date().toISOString(), ended_at: new Date().toISOString(), deleted: false, delete_reason: null,
      created_by: gi.id, created_by_name: 'Giovana Irina', created_at: new Date(Date.now() + 9e6).toISOString(), updated_by: gi.id, updated_by_name: 'Giovana Irina', updated_at: new Date(Date.now() + 9e6).toISOString(), version: 1,
    });
    await page.goto(base + '#/partidas');
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await page.waitForFunction(() => document.querySelectorAll('.match-card').length === 4, null, { timeout: 10000 });
    check('partida de outro familiar aparece', true);
    await shot('10-historico');

    // 7. Filtros
    await page.click('summary:has-text("Filtros")');
    await page.selectOption('.filter-grid select >> nth=3', 'desistencia');
    await page.waitForFunction(() => document.querySelectorAll('.match-card').length === 1);
    check('filtro por situação', true);

    // 8. Ranking / estatísticas / confrontos
    await page.goto(base + '#/ranking');
    await page.waitForSelector('.rank-card');
    check('ranking exibido', (await page.locator('.rank-card').count()) >= 8);
    await shot('11-ranking');
    await page.click('.tab:has-text("Duplas")');
    await page.waitForSelector('.rank-card');
    await page.goto(base + '#/estatisticas');
    await page.waitForSelector('.stat-grid');
    const statsText = await page.textContent('.view');
    check('estatísticas: 4 partidas', /Partidas\s*4/.test(statsText));
    await shot('12-estatisticas');
    await page.goto(base + '#/estatisticas/confrontos');
    await page.selectOption('.two-col select >> nth=0', P('Igor').id);
    await page.selectOption('.two-col select >> nth=1', P('Anddré').id);
    await page.waitForSelector('.h2h-score');
    check('confronto Igor × Anddré', (await page.textContent('.h2h-score')).includes('1'));
    await shot('13-confrontos');

    // 9. Admin: correção com auditoria e exclusão
    await page.goto(base + `#/partida/${m1.id}`);
    await page.waitForSelector('.match-detail');
    await page.click('button:has-text("Corrigir")');
    await page.fill('.modal .two-col input >> nth=1', '2200');
    await page.click('.modal button:has-text("Salvar correção")');
    await until(() => m1.score_b === 2200);
    check('correção enviada com nova versão', m1.score_b === 2200 && m1.version === 2, `v${m1.version} b=${m1.score_b}`);
    check('auditoria registrada', mock.state.db.audit_log.filter((a) => a.entity_id === m1.id).length === 2);
    await page.reload();
    await page.waitForSelector('.audit-list li');
    await shot('14-auditoria');
    await page.click('button:has-text("Excluir")');
    await page.fill('.modal textarea', 'Registrada em duplicidade');
    await page.click('.modal button:has-text("Excluir")');
    await until(() => m1.deleted === true);
    check('exclusão lógica', m1.deleted === true && m1.delete_reason === 'Registrada em duplicidade');

    // 10. Família e modo claro/escuro
    await page.goto(base + '#/familia');
    await page.waitForSelector('.member-card');
    check('8 participantes listados', (await page.locator('.member-card').count()) === 8);
    await shot('15-familia');
    await page.goto(base + '#/familia/conta');
    await page.waitForSelector('.photo-picker');
    check('bloco "Sua foto" exibido', await page.isVisible('button:has-text("Enviar foto")'));
    await shot('15b-sua-foto');
    await page.click('.segmented button:has-text("Escuro")');
    await page.goto(base + '#/inicio');
    await page.waitForSelector('.hero');
    check('tema escuro aplicado', (await page.evaluate(() => document.documentElement.dataset.theme)) === 'dark');
    await shot('16-inicio-escuro');
    await page.goto(base + '#/ranking');
    await page.waitForSelector('.rank-card');
    await shot('17-ranking-escuro');

    // 11. Conflito: servidor alterado por outra pessoa enquanto este aparelho editava offline
    await page.goto(base + '#/nova');
    await page.click('.mode-card:has-text("Duplas")');
    await page.click('.chip:has-text("Igor")'); await page.click('.chip:has-text("Laís")');
    await page.click('button:has-text("Continuar")');
    await page.click('.chip:has-text("Anddré")'); await page.click('.chip:has-text("Fernando")');
    await page.click('button:has-text("Continuar")');
    await page.click('button:has-text("Acompanhar placar durante a partida")');
    await page.waitForSelector('.team-cards');
    await page.fill('.team-card.team-a .add-input', '250');
    await page.click('.team-card.team-a button:has-text("Somar")');
    check('placar ao vivo soma pontos', (await page.inputValue('.score-input >> nth=0')) === '250');
    await shot('05b-placar-ao-vivo');
    await page.waitForFunction(() => document.querySelector('.sync-indicator')?.classList.contains('sync-ok'), null, { timeout: 8000 });
    const m5 = mock.state.db.matches[mock.state.db.matches.length - 1];
    mock.state.offline = true; await ctx.setOffline(true);
    await page.evaluate(() => window.dispatchEvent(new Event('offline')));
    await page.locator('.score-input').nth(0).fill('700');
    await page.waitForTimeout(1600);
    Object.assign(m5, { score_a: 1234, version: m5.version + 1, updated_by_name: 'Giovana Irina', updated_at: new Date(Date.now() + 1e7).toISOString() });
    mock.state.offline = false; await ctx.setOffline(false);
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await page.waitForSelector('.sync-error', { timeout: 10000 });
    check('conflito detectado e não sobrescrito', m5.score_a === 1234 && mock.state.db.sync_conflicts.length === 1);
    await page.goto(base + '#/sincronizacao');
    await page.waitForSelector('.queue-card');
    await shot('18-conflito');

    // 12. Cadastro próprio com código da família
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(base + '#/familia/contas');
    await page.waitForSelector('input[placeholder^="Novo código"]');
    await page.fill('input[placeholder^="Novo código"]', 'canastra2026');
    await page.click('button:has-text("Salvar código")');
    await until(() => mock.state.familyCode === 'CANASTRA2026');
    check('admin define o código da família', mock.state.familyCode === 'CANASTRA2026');
    const ctx2 = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: SHOTS ? 2 : 1, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo' });
    await ctx2.route(`${FAKE_URL}/**`, (route) => mock.handle(route));
    const p2 = await ctx2.newPage();
    p2.on('pageerror', (e) => errors.push(e.message));
    await p2.goto(base);
    await p2.click('button:has-text("Criar minha conta")');
    await p2.fill('input[type=email]', 'tia@familia.test');
    await p2.fill('input[autocomplete="new-password"] >> nth=0', 'segredo123');
    await p2.fill('input[autocomplete="new-password"] >> nth=1', 'segredo123');
    if (SHOTS) await p2.screenshot({ path: path.join(SHOTS, '20-criar-conta.png') });
    await p2.click('button:has-text("Criar conta")');
    await p2.waitForSelector('input[placeholder="Código da família"]');
    await p2.fill('input[placeholder="Código da família"]', 'errado');
    await p2.click('button:has-text("Continuar")');
    await p2.waitForSelector('text=Código da família incorreto.');
    check('código errado recusado', true);
    await p2.fill('input[placeholder="Código da família"]', ' Canastra2026 ');
    await p2.click('button:has-text("Continuar")');
    await p2.waitForSelector('text=Quem é você?');
    check('Igor e Giovana (já com conta) fora da lista', !(await p2.isVisible('.chip:has-text("Igor")')) && await p2.isVisible('.chip:has-text("Laís")'));
    await p2.click('.chip:has-text("Laís")');
    if (SHOTS) await p2.screenshot({ path: path.join(SHOTS, '21-quem-e-voce.png') });
    await p2.click('button:has-text("Entrar na família")');
    await p2.waitForSelector('.hero', { timeout: 10000 });
    await p2.waitForFunction(() => document.querySelector('.hero')?.textContent.includes('Laís'), null, { timeout: 10000 }).catch(() => {});
    check('novo usuário entra e vê o início', (await p2.textContent('.hero')).includes('Laís'));
    if (SHOTS) await p2.screenshot({ path: path.join(SHOTS, '22-novo-usuario-inicio.png') });
    await ctx2.close();

    // 13. Desktop
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto(base + '#/estatisticas');
    await page.waitForSelector('.stat-grid');
    await shot('19-desktop');

    check('sem erros de JavaScript', errors.length === 0, errors.join(' | '));
  } catch (e) {
    check('execução do roteiro', false, e.message.split('\n')[0]);
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'erro.png') });
    console.log(errors.join('\n'));
  } finally {
    await browser.close();
    srv.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} verificações OK`);
  process.exit(failed.length ? 1 : 0);
})();
