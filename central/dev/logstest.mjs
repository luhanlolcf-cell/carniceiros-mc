import { application } from '../functions/routes.mjs';
import { startLocalBackend, createMemoryRuntime } from './local.mjs';

const backend = await startLocalBackend(application);
const API = backend.origin + '/functions/v1/app';
const rt = backend.runtime;
const rowsOf = t => rt.tables[t];
let pass = 0, fail = 0;
const ok = (cond, label, extra) => { if (cond) { pass++; console.log('  PASS ' + label); } else { fail++; console.log('  FAIL ' + label + (extra !== undefined && extra !== null ? ' :: ' + JSON.stringify(extra) : '')); } };

function jar() {
  const cookies = new Map();
  return {
    header: () => [...cookies].map(([k, v]) => `${k}=${v}`).join('; '),
    absorb(res) {
      const sc = res.headers.get('set-cookie'); if (!sc) return;
      const pair = sc.split(';')[0], at = pair.indexOf('=');
      const name = pair.slice(0, at).trim(), value = pair.slice(at + 1);
      if (value === '') cookies.delete(name); else cookies.set(name, value);
    },
  };
}
async function req(method, path, body, j) {
  const init = { method, headers: {} };
  if (body !== undefined) { init.headers['content-type'] = 'application/json'; init.body = JSON.stringify(body); }
  if (j) { const c = j.header(); if (c) init.headers.cookie = c; }
  const res = await fetch(API + path, init);
  if (j) j.absorb(res);
  const txt = await res.text();
  let data = null; try { data = txt ? JSON.parse(txt) : null; } catch { data = txt; }
  return { status: res.status, data };
}

const admin = jar(), member = jar();
const BOB = { name: 'BOB', email: 'bob@carniceiros.mc', password: 'SenhaForte123' };

// Suíte de auditoria e segurança: roda o backend local em porta efêmera e inspeciona as tabelas em memória.
console.log('== auth ==');
ok((await req('POST', '/api/auth/bootstrap', BOB, admin)).status === 201, 'bootstrap admin');
ok((await req('POST', '/api/auth/logout', {}, admin)).status === 200, 'logout');
const bad = await req('POST', '/api/auth/login', { email: BOB.email, password: 'errada12345' }, admin);
ok(bad.status === 401 && bad.data.error === 'invalid_credentials', 'senha errada 401', bad.status);
const login = await req('POST', '/api/auth/login', BOB, admin);
ok(login.status === 200 && login.data.level === 'admin', 'login 200', login.status);
const logins = rowsOf('audit_log').filter(r => r.action === 'login');
ok(logins.length === 2 && logins.every(r => r.entity === 'user' && r.owner_id === rt.state.user), 'audit grava os 2 logins', logins.map(l => [l.action, l.actor_name]));
const secFail = rowsOf('security_log').filter(r => r.event === 'login_failed');
ok(secFail.length === 1 && secFail[0].email === BOB.email && secFail[0].route === '/api/auth/login', 'security grava login_failed', secFail);
const dump = JSON.stringify(rowsOf('security_log')) + JSON.stringify(rowsOf('audit_log'));
ok(!dump.includes('errada12345') && !dump.includes('SenhaForte123'), 'nenhuma senha nos logs');
ok(!/[A-Za-z0-9_-]{40,}/.test(dump), 'nenhum token de sessão/convite nos logs');

console.log('== mutations auditadas ==');
const evt = await req('POST', '/api/events', { id: crypto.randomUUID(), title: 'Rolê de Teste', kind: 'Passeio', event_date: '2030-01-15' }, admin);
ok(evt.status === 201, 'evento criado', evt.status);
ok((await req('PATCH', `/api/events/${evt.data.id}`, { title: 'Rolê de Teste', location: 'Sede' }, admin)).status === 200, 'evento editado');
ok((await req('POST', '/api/members', { id: crypto.randomUUID(), name: 'NOVO' }, admin)).status === 201, 'membro criado');
ok((await req('POST', '/api/meetings', { id: crypto.randomUUID(), title: 'Reunião X', scheduled_at: new Date(Date.now() + 864e5).toISOString() }, admin)).status === 201, 'reunião criada');
ok((await req('POST', '/api/estoque', { id: crypto.randomUUID(), produto: 'Pneu Traseiro', quantidade: 4 }, admin)).status === 201, 'estoque criado');
ok((await req('DELETE', `/api/events/${evt.data.id}`, {}, admin)).status === 200, 'evento excluído');
const actions = rowsOf('audit_log').map(r => r.action);
for (const a of ['event_create', 'event_update', 'event_delete', 'member_create', 'meeting_create', 'estoque_create']) ok(actions.includes(a), 'audit contém ' + a, actions);
const created = rowsOf('audit_log').find(r => r.action === 'event_create');
ok(created.entity === 'event' && created.entity_id === evt.data.id && created.actor_name === 'BOB', 'audit traz ator e entidade', created);
ok(JSON.stringify(created.detail) === JSON.stringify({ title: 'Rolê de Teste', kind: 'Passeio', source: 'manual', fixado: false }), 'event_create registra só título/tipo/origem/fixado', created.detail);
ok(!JSON.stringify(created.detail).includes('event_date'), 'event_create não espelha o registro inteiro', created.detail);
const updated = rowsOf('audit_log').find(r => r.action === 'event_update');
ok(JSON.stringify(updated.detail) === JSON.stringify({ fields: ['title', 'location'] }), 'event_update lista nomes, nunca valores', updated.detail);
const deleted = rowsOf('audit_log').find(r => r.action === 'event_delete');
ok(deleted.detail.title === 'Rolê de Teste', 'event_delete guarda o título apagado', deleted.detail);

console.log('== leitura admin ==');
const page = await req('GET', '/api/admin/audit?limit=5', undefined, admin);
ok(page.status === 200 && page.data.items.length === 5 && page.data.has_more === true, 'audit paginado', page.data?.items?.length);
const cursor = page.data.items.at(-1).created_at;
const older = await req('GET', '/api/admin/audit?before=' + encodeURIComponent(cursor), undefined, admin);
ok(older.status === 200 && older.data.items.length && older.data.items.every(i => i.created_at < cursor), 'cursor before', [older.data.items.length, cursor]);
const byAction = await req('GET', '/api/admin/audit?action=event_create', undefined, admin);
ok(byAction.status === 200 && byAction.data.items.length === 1 && byAction.data.items[0].action === 'event_create', 'filtro action', byAction.data.items.length);
const secPage = await req('GET', '/api/admin/security', undefined, admin);
ok(secPage.status === 200 && secPage.data.items.every(i => 'event' in i && !('owner_id' in i)), 'security projeta colunas existentes', secPage.data.items[0]);
ok(secPage.data.items.map(i => i.event).includes('login_failed'), 'security lista login_failed', secPage.data.items.map(i => i.event));
ok((await req('GET', '/api/admin/security?event=forbidden', undefined, admin)).data.items.length === 0, 'filtro event ainda vazio');

console.log('== negação de permissão ==');
const userRes = await req('POST', '/api/users', { id: crypto.randomUUID(), name: 'CONVIDADO' }, admin);
ok(userRes.status === 201 && userRes.data.invite_token, 'usuário convidado', userRes.status);
const accept = await req('POST', '/api/auth/accept-invite', { token: userRes.data.invite_token, email: 'convidado@carniceiros.mc', password: 'OutraSenha123' }, member);
ok(accept.status === 200 && accept.data.level === 'membro', 'membro ativado', accept.status);
const memberLogin = await req('POST', '/api/auth/login', { email: 'convidado@carniceiros.mc', password: 'OutraSenha123' }, member);
ok(memberLogin.status === 200 && memberLogin.data.level === 'membro', 'login do membro', memberLogin.status);
const beforeDenied = rowsOf('security_log').filter(r => r.event === 'forbidden').length;
const denied = await req('POST', '/api/members', { id: crypto.randomUUID(), name: 'NAO' }, member);
const deniedContas = await req('GET', '/api/contas', undefined, member);
const deniedLogs = await req('GET', '/api/admin/audit', undefined, member);
ok(denied.status === 403 && denied.data.error === 'forbidden', 'membro não cria membro', denied.status);
ok(deniedContas.status === 403, 'membro não vê contas', deniedContas.status);
ok(deniedLogs.status === 403, 'membro não lê a auditoria', deniedLogs.status);
const forbidden = rowsOf('security_log').filter(r => r.event === 'forbidden');
ok(forbidden.length === beforeDenied + 3, 'cada 403 gerou um registro', [beforeDenied, forbidden.length]);
ok(forbidden.every(f => f.user_id === memberLogin.data.id && f.route && f.detail?.guard), 'forbidden traz usuário, rota e guard', forbidden.map(f => [f.route, f.detail?.guard]));
ok(new Set(forbidden.map(f => f.detail?.guard)).size >= 2, 'guards distintos registrados', [...new Set(forbidden.map(f => f.detail?.guard))]);
ok(forbidden.every(f => f.email && f.client), 'forbidden identifica e-mail e dispositivo', forbidden.map(f => [f.email, f.client]));
ok(rowsOf('audit_log').filter(r => r.action === 'member_create').length === 1, '403 não gravou auditoria de escrita');

console.log('== rate limit ==');
await req('POST', '/__local/control', { action: 'reset-limiter' });
let statuses = [];
for (let i = 0; i < 12; i++) statuses.push((await req('POST', '/api/auth/login', { email: 'alguem@carniceiros.mc', password: 'senhaerrada1' })).status);
ok(statuses.filter(s => s === 429).length >= 1, 'tentativas extras 429', statuses.join(','));
const limited = rowsOf('security_log').filter(r => r.event === 'rate_limited');
ok(limited.length >= 1 && limited[0].email === 'alguem@carniceiros.mc' && limited[0].route === '/api/auth/login', 'security grava rate_limited', limited.length);

console.log('== prune (retenção 90 dias) ==');
const old = new Date(Date.now() - 200 * 864e5).toISOString();
rowsOf('audit_log').push({ id: crypto.randomUUID(), owner_id: rt.state.user, actor_id: null, actor_name: 'velho', action: 'event_create', entity: 'event', entity_id: 'x', detail: null, created_at: old });
rowsOf('security_log').push({ id: crypto.randomUUID(), event: 'login_failed', email: 'velho@x.mc', user_id: null, ip: null, route: null, client: null, detail: null, created_at: old });
const totalBefore = rowsOf('audit_log').length + rowsOf('security_log').length;
ok((await req('POST', '/api/admin/logs/prune', {}, member)).status === 403, 'membro não purga');
const pruned = await req('POST', '/api/admin/logs/prune', {}, admin);
ok(pruned.status === 200 && pruned.data.purged === 2, 'prune remove só os antigos', pruned.data);
const forbiddenAfterPrune = rowsOf('security_log').filter(r => r.event === 'forbidden').length - forbidden.length;
ok(rowsOf('audit_log').length + rowsOf('security_log').length === totalBefore - 2 + 1 + forbiddenAfterPrune, 'as 2 antigas saíram; entrou só logs_prune', [totalBefore, rowsOf('audit_log').length, rowsOf('security_log').length, forbiddenAfterPrune]);
ok(rowsOf('audit_log').some(r => r.action === 'logs_prune'), 'prune é auditado');
const still = await req('GET', '/api/admin/audit?limit=500', undefined, admin);
ok(still.data.items.every(i => i.created_at >= new Date(Date.now() - 90 * 864e5).toISOString()), 'nada recente foi perdido', still.data.items.length);

console.log('== resiliência: tabelas de log ausentes ==');
const broken = createMemoryRuntime();
delete broken.tables.audit_log; delete broken.tables.security_log;
const brokenHandle = application(broken);
let brokenCookie = '';
async function direct(method, path, body) {
  const init = { method, headers: {} };
  if (body !== undefined) { init.headers['content-type'] = 'application/json'; init.body = JSON.stringify(body); }
  if (brokenCookie) init.headers.cookie = brokenCookie;
  try {
    const res = await brokenHandle({ request: new Request(API + path, init), user: { id: 'local-b' } });
    const sc = res.headers.get('set-cookie');
    if (sc) { const pair = sc.split(';')[0]; brokenCookie = pair.split('=')[1] === '' ? '' : pair; }
    const txt = await res.text();
    let data = null; try { data = txt ? JSON.parse(txt) : null; } catch { data = txt; }
    return { status: res.status, data };
  } catch (error) { return { status: error.status ?? 500, data: { error: error.code } }; }
}
const b1 = await direct('POST', '/api/auth/bootstrap', { name: 'X', email: 'x@carniceiros.mc', password: 'SenhaForte123' });
ok(b1.status === 201, 'bootstrap ocorre sem a tabela de auditoria', b1);
const b2 = await direct('POST', '/api/members', { id: crypto.randomUUID(), name: 'SEMLOG' });
ok(b2.status === 201, 'escrita do clube não depende do log', b2);
const b3 = await direct('POST', '/api/auth/login', { email: 'y@carniceiros.mc', password: 'nao' });
ok(b3.status === 401 && b3.data.error === 'invalid_credentials', 'login_failed sem a tabela ainda nega', b3);
const b4 = await direct('GET', '/api/admin/audit');
ok(b4.status === 400 || (b4.status === 200 && Array.isArray(b4.data.items)), 'leitura responde erro controlado sem travar', b4);

await backend.close();
console.log('\nPASS ' + pass + '  FAIL ' + fail);
process.exit(fail ? 1 : 0);
