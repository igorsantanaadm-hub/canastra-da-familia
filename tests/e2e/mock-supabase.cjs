// Supabase simulado (Auth + PostgREST mínimos) para testes de navegador com Playwright.
// Implementa apenas o necessário para o app: login, perfis, participantes, partidas
// (inserção, atualização com versão), conflitos e auditoria.
const crypto = require('crypto');

function b64(o) { return Buffer.from(JSON.stringify(o)).toString('base64url'); }
function jwt(payload) { return `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64(payload)}.sig`; }

function createMock() {
  const users = [
    { id: 'aaaaaaaa-0000-4000-8000-000000000001', email: 'igor@familia.test', password: 'senha123', role: 'admin', pname: 'Igor' },
    { id: 'aaaaaaaa-0000-4000-8000-000000000002', email: 'gi@familia.test', password: 'senha123', role: 'familiar', pname: 'Giovana Irina' },
  ];
  const names = ['Igor', 'Giovana Irina', 'Anddré', 'Izadora Azmynne', 'Sandra Mesquita', 'Laís', 'Leonardo', 'Fernando'];
  const now = () => new Date().toISOString();
  const db = {
    participants: names.map((name, i) => ({ id: `bbbbbbbb-0000-4000-8000-00000000000${i + 1}`, name, photo_url: null, active: true, created_at: now(), updated_at: now() })),
    profiles: [],
    matches: [],
    sync_conflicts: [],
    audit_log: [],
  };
  for (const u of users) {
    db.profiles.push({ id: u.id, email: u.email, role: u.role, active: true, participant_id: db.participants.find((p) => p.name === u.pname).id, created_at: now(), updated_at: now() });
  }
  const state = { offline: false, db, users, requests: [], familyCode: null };
  let clock = Date.now();
  const tick = () => { clock += 1000; return new Date(clock).toISOString(); };

  function session(u) {
    const exp = Math.floor(Date.now() / 1000) + 3600;
    return {
      access_token: jwt({ sub: u.id, email: u.email, role: 'authenticated', aud: 'authenticated', exp, session_id: crypto.randomUUID() }),
      token_type: 'bearer', expires_in: 3600, expires_at: exp, refresh_token: crypto.randomUUID(),
      user: { id: u.id, aud: 'authenticated', role: 'authenticated', email: u.email, app_metadata: {}, user_metadata: {}, created_at: now() },
    };
  }
  const userFromAuth = (h) => {
    const t = (h.authorization || '').replace(/^Bearer /i, '');
    try { const p = JSON.parse(Buffer.from(t.split('.')[1], 'base64url').toString()); return users.find((u) => u.id === p.sub) || null; } catch { return null; }
  };
  const nameOf = (u) => u ? u.pname : null;

  function applyFilters(rows, params) {
    for (const [k, v] of params) {
      if (['select', 'order', 'offset', 'limit', 'on_conflict', 'columns'].includes(k)) continue;
      const [op, ...rest] = v.split('.');
      const val = rest.join('.');
      rows = rows.filter((r) => {
        const cur = r[k];
        if (op === 'eq') return String(cur) === val;
        if (op === 'gte') return String(cur) >= val;
        return true;
      });
    }
    return rows;
  }

  async function handle(route) {
    const req = route.request();
    const url = new URL(req.url());
    state.requests.push(`${req.method()} ${url.pathname}${url.search}`);
    if (state.offline) return route.abort('internetdisconnected');
    const headers = req.headers();
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': '*' };
    const json = (status, body, extra = {}) => route.fulfill({ status, headers: { ...cors, 'content-type': 'application/json', ...extra }, body: body === undefined ? '' : JSON.stringify(body) });
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const body = req.postData() ? JSON.parse(req.postData()) : null;
    const path = url.pathname;

    // ---------- Auth
    if (path === '/auth/v1/token') {
      const u = users.find((x) => x.email === body.email && x.password === body.password);
      if (!u) return json(400, { error: 'invalid_grant', error_description: 'Invalid login credentials', msg: 'Invalid login credentials', code: 'invalid_credentials' });
      return json(200, session(u));
    }
    if (path === '/auth/v1/user') {
      const u = userFromAuth(headers);
      return u ? json(200, session(u).user) : json(401, { msg: 'invalid' });
    }
    if (path === '/auth/v1/logout') return json(204);
    if (path === '/auth/v1/signup') {
      if (users.some((x) => x.email === body.email)) return json(422, { code: 'user_already_exists', msg: 'User already registered' });
      const u = { id: crypto.randomUUID(), email: body.email, password: body.password, role: 'familiar', pname: null };
      users.push(u);
      db.profiles.push({ id: u.id, email: u.email, role: 'familiar', active: false, participant_id: null, created_at: now(), updated_at: now() });
      return json(200, session(u));
    }
    if (path === '/auth/v1/recover') return json(200, {});

    // ---------- RPC
    const rpc = path.match(/^\/rest\/v1\/rpc\/(\w+)$/);
    if (rpc) {
      const u = userFromAuth(headers);
      if (!u) return json(401, { message: 'JWT required' });
      const prof = db.profiles.find((p) => p.id === u.id);
      const okCode = (c) => state.familyCode && String(c || '').trim().toUpperCase() === state.familyCode;
      switch (rpc[1]) {
        case 'set_family_code': state.familyCode = body.p_code.trim().toUpperCase(); state.familyCodeAt = now(); return json(200, null);
        case 'family_code_info': return json(200, prof.role === 'admin' ? state.familyCodeAt || null : null);
        case 'list_unlinked_participants':
          if (!okCode(body.p_code)) return json(200, { ok: false, error: 'Código da família incorreto.' });
          return json(200, { ok: true, people: db.participants.filter((p) => p.active && !db.profiles.some((x) => x.participant_id === p.id)).map(({ id, name }) => ({ id, name })) });
        case 'join_family': {
          if (!okCode(body.p_code)) return json(200, { ok: false, error: 'Código da família incorreto.' });
          let pid = body.p_participant_id;
          if (!pid) { pid = crypto.randomUUID(); db.participants.push({ id: pid, name: body.p_new_name, active: true, photo_url: null, created_at: now(), updated_at: now() }); }
          Object.assign(prof, { participant_id: pid, active: true });
          u.pname = db.participants.find((p) => p.id === pid).name;
          return json(200, { ok: true });
        }
        default: return json(404, { code: 'PGRST202', message: 'Could not find the function' });
      }
    }

    // ---------- REST
    const m = path.match(/^\/rest\/v1\/(\w+)$/);
    if (!m) return json(404, { message: 'not found' });
    const table = m[1];
    const u = userFromAuth(headers);
    if (!u) return json(401, { message: 'JWT required', code: 'PGRST301' });
    const prof = db.profiles.find((p) => p.id === u.id);
    const isAdmin = prof.role === 'admin' && prof.active;
    const wantsObject = (headers.accept || '').includes('vnd.pgrst.object');
    const params = [...url.searchParams.entries()];
    const respond = (rows) => {
      if (wantsObject) return rows.length === 1 ? json(200, rows[0]) : json(406, { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned' });
      return json(200, rows);
    };

    if (req.method() === 'GET') {
      let rows = applyFilters([...db[table]], params);
      if (table === 'profiles' && !isAdmin) rows = rows.filter((r) => r.id === u.id);
      if (table === 'audit_log' && !isAdmin) rows = [];
      const order = url.searchParams.get('order');
      if (order) {
        const keys = order.split(',').map((o) => o.split('.'));
        rows.sort((a, b) => { for (const [k, dir] of keys) { const c = String(a[k]).localeCompare(String(b[k])); if (c) return dir === 'desc' ? -c : c; } return 0; });
      }
      const off = Number(url.searchParams.get('offset') || 0);
      const lim = url.searchParams.get('limit');
      rows = rows.slice(off, lim ? off + Number(lim) : undefined);
      return respond(rows);
    }

    if (req.method() === 'POST') {
      const list = Array.isArray(body) ? body : [body];
      const out = [];
      for (const r of list) {
        if (table === 'matches') {
          if (db.matches.some((x) => x.id === r.id)) {
            if ((headers.prefer || '').includes('ignore-duplicates')) continue;
            return json(409, { code: '23505', message: 'duplicate key value violates unique constraint "matches_pkey"' });
          }
          if (!isAdmin && r.created_by !== u.id) return json(403, { code: '42501', message: 'new row violates row-level security policy' });
          const t = tick();
          const row = { ...r, version: 1, created_by_name: nameOf(u), created_at: t, updated_at: t, updated_by: u.id, updated_by_name: nameOf(u) };
          db.matches.push(row);
          db.audit_log.push({ id: db.audit_log.length + 1, entity: 'matches', entity_id: row.id, action: 'insert', changed_by: u.id, changed_by_name: nameOf(u), changed_at: t, old_data: null, new_data: row });
          out.push(row);
        } else if (table === 'sync_conflicts') {
          const row = { id: db.sync_conflicts.length + 1, ...r, reported_by: u.id, reported_name: nameOf(u), resolved: false, created_at: tick() };
          db.sync_conflicts.push(row); out.push(row);
        } else if (table === 'participants') {
          if (!isAdmin) return json(403, { code: '42501', message: 'row-level security' });
          const ex = db.participants.find((p) => p.id === r.id);
          if (ex) Object.assign(ex, r, { updated_at: tick() }); else { const row = { id: crypto.randomUUID(), created_at: now(), updated_at: now(), ...r }; db.participants.push(row); out.push(row); continue; }
          out.push(ex);
        }
      }
      return respond(out);
    }

    if (req.method() === 'PATCH') {
      let rows = applyFilters([...db[table]], params);
      const out = [];
      for (const cur of rows) {
        if (table === 'matches') {
          const allowed = isAdmin || (cur.created_by === u.id && cur.status === 'em_andamento' && !cur.deleted);
          if (!allowed) continue;
          const old = { ...cur };
          Object.assign(cur, body, { version: cur.version + 1, updated_at: tick(), updated_by: u.id, updated_by_name: nameOf(u) });
          db.audit_log.push({ id: db.audit_log.length + 1, entity: 'matches', entity_id: cur.id, action: 'update', changed_by: u.id, changed_by_name: nameOf(u), changed_at: cur.updated_at, old_data: old, new_data: { ...cur } });
        } else {
          if (!isAdmin) continue;
          Object.assign(cur, body, { updated_at: tick() });
        }
        out.push(cur);
      }
      return respond(out);
    }
    return json(405, { message: 'method' });
  }

  return { state, handle };
}

module.exports = { createMock, jwt };
