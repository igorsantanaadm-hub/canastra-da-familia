// Garante que todo arquivo do app esteja na lista de cache do Service Worker
// (senão ele não funcionaria offline).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const APP = path.resolve(import.meta.dirname, '../app');
const IGNORE = new Set(['sw.js', 'vendor/supabase-LICENSE.txt', '.nojekyll']);

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? walk(p) : [path.relative(APP, p).split(path.sep).join('/')];
  });
}

test('service worker armazena todos os arquivos do app', () => {
  const sw = fs.readFileSync(path.join(APP, 'sw.js'), 'utf8');
  const listed = new Set([...sw.matchAll(/'\.\/([^']+)'/g)].map((m) => m[1]));
  const files = walk(APP).filter((f) => !IGNORE.has(f));
  const missing = files.filter((f) => !listed.has(f));
  assert.deepEqual(missing, [], `Adicione ao ASSETS do sw.js: ${missing.join(', ')}`);
  const extra = [...listed].filter((f) => !fs.existsSync(path.join(APP, f)));
  assert.deepEqual(extra, [], `Arquivos inexistentes no sw.js: ${extra.join(', ')}`);
});

test('nenhuma chave secreta no código público', () => {
  for (const f of walk(APP).filter((x) => x.endsWith('.js') && !x.startsWith('vendor/'))) {
    const src = fs.readFileSync(path.join(APP, f), 'utf8');
    assert.ok(!/sb_secret_[A-Za-z0-9]/.test(src), `${f} contém chave secreta`);
    assert.ok(!/service_role"\s*:/.test(src) && !/eyJ[^'"]*\.eyJ[^'"]*c2VydmljZV9yb2xl/.test(src), `${f} parece conter a chave service_role`);
  }
});

test('versão do service worker é carimbada na publicação', () => {
  const sw = fs.readFileSync(path.join(APP, 'sw.js'), 'utf8');
  assert.match(sw, /^const VERSION = '[^']*';$/m, 'sw.js precisa da linha "const VERSION = \'...\';" (o pages.yml a substitui)');
  const wf = fs.readFileSync(path.resolve(APP, '../.github/workflows/pages.yml'), 'utf8');
  assert.ok(wf.includes('const VERSION ='), 'pages.yml deve carimbar a versão do sw.js');
});

test('backup automático não expõe credenciais no repositório público', () => {
  const root = path.resolve(import.meta.dirname, '..');
  const wf = fs.readFileSync(path.join(root, '.github/workflows/backup.yml'), 'utf8');
  const sh = fs.readFileSync(path.join(root, 'scripts/backup.sh'), 'utf8');
  assert.match(wf, /secrets\.SUPABASE_DB_URL/);
  assert.match(wf, /secrets\.BACKUP_DEPLOY_KEY/);
  assert.doesNotMatch(wf + sh, /postgres(ql)?:\/\/[^$\s]/, 'URI do banco escrita no código');
  assert.doesNotMatch(wf + sh, /BEGIN OPENSSH PRIVATE KEY/, 'chave privada no código');
  assert.doesNotMatch(wf + sh, /set -x|--debug/, 'modo verboso pode vazar dados no log público');
});
