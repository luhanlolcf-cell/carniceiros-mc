// O harness puro (sem vite) responde melhor o pré-voo OPTIONS; em dev com npm run dev use a porta padrão.
const BASE = process.env.API_BASE ?? 'http://127.0.0.1:5173';
const API = BASE + '/functions/v1/app';
const uuid = () => crypto.randomUUID();
let pass = 0, fail = 0;
const ok = (cond, label, extra) => { if (cond) { pass++; console.log('  PASS ' + label); } else { fail++; console.log('  FAIL ' + label + (extra ? ' :: ' + JSON.stringify(extra) : '')); } };

function jar() {
  const cookies = new Map();
  return {
    header: () => [...cookies].map(([k, v]) => `${k}=${v}`).join('; '),
    absorb(res) {
      const sc = res.headers.get('set-cookie');
      if (!sc) return;
      const pair = sc.split(';')[0];
      const at = pair.indexOf('=');
      const name = pair.slice(0, at).trim(); const value = pair.slice(at + 1);
      if (value === '') cookies.delete(name); else cookies.set(name, value);
    },
  };
}
const admin = jar(), member = jar();

async function req(method, path, body, j) {
  const init = { method, headers: {} };
  if (body !== undefined) { init.headers['content-type'] = 'application/json'; init.body = JSON.stringify(body); }
  if (j) { const c = j.header(); if (c) init.headers.cookie = c; }
  const res = await fetch(API + path, init);
  if (j) j.absorb(res);
  let data = null; const txt = await res.text();
  try { data = txt ? JSON.parse(txt) : null; } catch { data = txt; }
  return { status: res.status, data };
}
const sec = t => console.log('\n== ' + t + ' ==');

// tiny valid JPEG (1x1) bytes
const JPEG = Uint8Array.from(atob('/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q=='), c => c.charCodeAt(0));

const BOB = { name: 'BOB', email: 'bob@carniceiros.mc', password: 'SenhaForte123' };
const GUEST = { name: 'Convidado Teste', email: 'convidado@carniceiros.mc', password: 'OutraSenha123' };

sec('auth: anonymous locked + bootstrap admin');
const anonMe = await req('GET', '/api/me');
ok(anonMe.status === 401 && anonMe.data.error === 'login_required', 'anonymous /api/me 401', anonMe);
const anonList = await req('GET', '/api/members');
ok(anonList.status === 401, 'anonymous list 401', anonList);
const state0 = await req('GET', '/api/auth/state');
ok(state0.status === 200 && state0.data.bootstrap === true, 'state bootstrap=true (users empty + platform user)', state0);
const weak = await req('POST', '/api/auth/bootstrap', { ...BOB, password: 'curta' });
ok(weak.status === 400 && weak.data.error === 'weak_password', 'bootstrap weak password 400', weak);
const boot = await req('POST', '/api/auth/bootstrap', BOB, admin);
ok(boot.status === 201 && boot.data.level === 'admin' && boot.data.name === 'BOB', 'bootstrap admin 201', boot);
const bootAgain = await req('POST', '/api/auth/bootstrap', { ...BOB, email: 'outro@carniceiros.mc' }, admin);
ok(bootAgain.status === 409 && bootAgain.data.error === 'bootstrap_closed', 'bootstrap closed after first admin', bootAgain);
const state1 = await req('GET', '/api/auth/state');
ok(state1.data.bootstrap === false, 'state bootstrap=false', state1);
const me = await req('GET', '/api/me', undefined, admin);
ok(me.status === 200 && me.data.level === 'admin' && me.data.email === BOB.email, 'admin session /api/me', me);
// Backend novo sem dados (auto-hospedado): a própria rota de seed do app popula o clube antes das asserções.
if (process.env.SEED_VIA_API === '1') {
  const seeded = await req('POST', '/api/seed', undefined, admin);
  ok(seeded.status < 300, 'seed via /api/seed', seeded);
}
const sum0 = await req('GET', '/api/summary', undefined, admin);
ok(sum0.status === 200 && sum0.data.activeMembers === 18, 'summary sees club data (owner mapping)', sum0.data);

sec('members CRUD + idempotency + undo restore');
const mid = uuid();
const m1 = await req('POST', '/api/members', { id: mid, name: 'Teste Membro', nickname: 'Teste', patch: 'FULL PATCH', phone: '(11) 90000-0000' }, admin);
ok(m1.status === 201 && m1.data.id === mid, 'create member 201', m1);
const m2 = await req('POST', '/api/members', { id: mid, name: 'Teste Membro', patch: 'FULL PATCH' }, admin);
ok(m2.status === 200, 'idempotent re-create 200', m2);
const m3 = await req('PATCH', '/api/members/' + mid, { cargo: 'CONSELHO', funcao: 'ESTOQUE', patch: 'PROSPECT', active: false }, admin);
ok(m3.status === 200 && m3.data.cargo === 'CONSELHO' && m3.data.funcao === 'ESTOQUE' && m3.data.patch === 'PROSPECT' && m3.data.active === false, 'patch member cargo+funcao+patch+active', m3);
const m3bad = await req('PATCH', '/api/members/' + mid, { cargo: 'CHEFE' }, admin);
ok(m3bad.status === 400, 'unknown cargo rejected 400', m3bad);
const m4 = await req('DELETE', '/api/members/' + mid, undefined, admin);
ok(m4.status === 200, 'delete member', m4);
const m5 = await req('DELETE', '/api/members/' + mid, undefined, admin);
ok(m5.status === 404, 'delete again 404', m5);
const m6 = await req('POST', '/api/members', { id: mid, name: 'Teste Membro', patch: 'FULL PATCH' }, admin);
ok(m6.status === 201, 'undo restore same id 201', m6);
await req('DELETE', '/api/members/' + mid, undefined, admin);

sec('meeting lifecycle + versioning + conflict');
const meetId = uuid();
const meet = await req('POST', '/api/meetings', { id: meetId, title: 'Reunião de Teste', kind: 'Extraordinária', location: 'Sede', scheduled_at: '2026-12-15T23:00:00.000Z' }, admin);
ok(meet.status === 201 && meet.data.status === 'agendada' && meet.data.version === 1, 'create meeting agendada v1', meet);
const start = await req('POST', '/api/meetings/' + meetId + '/start', undefined, admin);
ok(start.status === 200 && start.data.status === 'em_andamento' && start.data.version === 2 && start.data.started_at, 'start -> em_andamento v2', start);
const start2 = await req('POST', '/api/meetings/' + meetId + '/start', undefined, admin);
ok(start2.status === 409 && start2.data.error === 'invalid_transition', 'start again 409 invalid_transition', start2);
const ata = await req('PATCH', '/api/meetings/' + meetId, { version: 2, ata_abertura: 'Abertura da reunião de teste.' }, admin);
ok(ata.status === 200 && ata.data.version === 3 && ata.data.ata_abertura, 'save ata v2->v3', ata);
const stale = await req('PATCH', '/api/meetings/' + meetId, { version: 2, ata_encerramento: 'x' }, admin);
ok(stale.status === 409 && stale.data.error === 'write_conflict', 'stale version 409 write_conflict', stale);

sec('pauta create + reorder + status + delete');
const p1id = uuid(), p2id = uuid();
const p1 = await req('POST', '/api/meetings/' + meetId + '/pauta', { id: p1id, title: 'Item A', description: 'desc A' }, admin);
const p2 = await req('POST', '/api/meetings/' + meetId + '/pauta', { id: p2id, title: 'Item B' }, admin);
ok(p1.status === 201 && p1.data.sort_order === 0 && p2.data.sort_order === 1, 'pauta sort_order 0,1', [p1.data, p2.data]);
const reorder = await req('POST', '/api/meetings/' + meetId + '/pauta/reorder', { order: [p2id, p1id] }, admin);
ok(reorder.status === 200, 'reorder ok', reorder);
const detail1 = await req('GET', '/api/meetings/' + meetId, undefined, admin);
ok(detail1.data.pauta[0].id === p2id && detail1.data.pauta[1].id === p1id, 'reorder reflected', detail1.data.pauta.map(p => p.title));
const pstat = await req('PATCH', '/api/pauta/' + p1id, { status: 'aprovado', decision: 'Aprovado por unanimidade.', discussion: 'Debate breve.' }, admin);
ok(pstat.status === 200 && pstat.data.status === 'aprovado' && pstat.data.decision, 'pauta status+decision', pstat);
const pdel = await req('DELETE', '/api/pauta/' + p2id, undefined, admin);
ok(pdel.status === 200, 'pauta delete', pdel);

sec('attendance set + update + bulk');
const members = (await req('GET', '/api/members', undefined, admin)).data;
const activeMembers = members.filter(m => m.active);
const a1 = await req('POST', '/api/meetings/' + meetId + '/attendance', { member_id: activeMembers[0].id, status: 'presente' }, admin);
ok(a1.status === 201 && a1.data.status === 'presente', 'attendance set 201', a1);
const a2 = await req('POST', '/api/meetings/' + meetId + '/attendance', { member_id: activeMembers[0].id, status: 'justificado' }, admin);
ok(a2.status === 200 && a2.data.status === 'justificado', 'attendance update 200', a2);
const bulk = await req('POST', '/api/meetings/' + meetId + '/attendance/bulk', { status: 'presente' }, admin);
ok(bulk.status === 200 && bulk.data.length === activeMembers.length, 'bulk covers active members', { got: bulk.data?.length, want: activeMembers.length });
const detail2 = await req('GET', '/api/meetings/' + meetId, undefined, admin);
const presente = detail2.data.attendance.filter(a => a.status === 'presente').length;
ok(presente === activeMembers.length, 'all active presente after bulk', presente);

sec('end meeting + ata encerramento');
const ataEnd = await req('PATCH', '/api/meetings/' + meetId, { version: 3, ata_encerramento: 'Encerrada às 21h.' }, admin);
ok(ataEnd.status === 200 && ataEnd.data.version === 4, 'ata encerramento v3->v4', ataEnd);
const ataTop = await req('PATCH', '/api/meetings/' + meetId, { version: 4, ata_topicos: [{ titulo: 'Financeiro', texto: '1. Caixa\n2. Mensalidade' }, { titulo: '', texto: '1. ' }] }, admin);
ok(ataTop.status === 200 && ataTop.data.version === 5 && Array.isArray(ataTop.data.ata_topicos) && ataTop.data.ata_topicos.length === 2 && ataTop.data.ata_topicos[0].titulo === 'Financeiro', 'ata_topicos persistem no PATCH', ataTop.data?.ata_topicos);
const ataTopGet = await req('GET', '/api/meetings/' + meetId, undefined, admin);
ok(ataTopGet.data.meeting.ata_topicos?.[0]?.texto === '1. Caixa\n2. Mensalidade', 'GET devolve os tópicos da ata', ataTopGet.data.meeting.ata_topicos);
const ataTopBad = await req('PATCH', '/api/meetings/' + meetId, { version: 5, ata_topicos: 'nao-e-lista' }, admin);
ok(ataTopBad.status === 400, 'ata_topicos não-lista dá 400', ataTopBad.status);
const ataTopClear = await req('PATCH', '/api/meetings/' + meetId, { version: 5, ata_topicos: [] }, admin);
ok(ataTopClear.status === 200 && Array.isArray(ataTopClear.data.ata_topicos) && ataTopClear.data.ata_topicos.length === 0, 'limpar tópicos volta a lista vazia', ataTopClear.data?.ata_topicos);
const end = await req('POST', '/api/meetings/' + meetId + '/end', undefined, admin);
ok(end.status === 200 && end.data.status === 'encerrada' && end.data.ended_at, 'end -> encerrada', end);
const end2 = await req('POST', '/api/meetings/' + meetId + '/end', undefined, admin);
ok(end2.status === 409, 'end again 409', end2);

sec('events CRUD + date filter + undo');
const evId = uuid();
const ev = await req('POST', '/api/events', { id: evId, title: 'Evento Teste', kind: 'Festa', location: 'Bar', event_date: '2026-12-20', start_time: '22:00', end_time: '03:00', description: 'desc' }, admin);
ok(ev.status === 201 && ev.data.source === 'manual', 'create event', ev);
const filtered = await req('GET', '/api/events?from=2026-12-19&to=2026-12-21', undefined, admin);
ok(filtered.status === 200 && filtered.data.some(e => e.id === evId) && filtered.data.every(e => e.event_date >= '2026-12-19' && e.event_date <= '2026-12-21'), 'date filter', filtered.data.map(e => e.event_date));
const evp = await req('PATCH', '/api/events/' + evId, { title: 'Evento Editado', kind: 'Passeio' }, admin);
ok(evp.status === 200 && evp.data.title === 'Evento Editado' && evp.data.kind === 'Passeio', 'patch event', evp);
const evOpen = await req('POST', '/api/events', { id: uuid(), title: 'Open House na Sede', kind: 'Open House', location: 'Sede', event_date: '2026-12-27', start_time: '16:00' }, admin);
ok(evOpen.status === 201 && evOpen.data.kind === 'Open House', 'Open House aceito como tipo de evento', evOpen);
const evOpenPatch = await req('PATCH', '/api/events/' + evOpen.data.id, { kind: 'Open House' }, admin);
ok(evOpenPatch.status === 200 && evOpenPatch.data.kind === 'Open House', 'Open House sobrevive ao editar o evento', evOpenPatch);
const evBogus = await req('POST', '/api/events', { id: uuid(), title: 'Tipo Inexistente', kind: 'Churrasco', event_date: '2026-12-27' }, admin);
ok(evBogus.status === 201 && evBogus.data.kind === 'Outro', 'tipo desconhecido cai para Outro', evBogus);
await req('DELETE', '/api/events/' + evOpen.data.id, undefined, admin);
await req('DELETE', '/api/events/' + evBogus.data.id, undefined, admin);
const evd = await req('DELETE', '/api/events/' + evId, undefined, admin);
ok(evd.status === 200, 'delete event', evd);
const evr = await req('POST', '/api/events', { id: evId, title: 'Evento Editado', kind: 'Passeio', event_date: '2026-12-20' }, admin);
ok(evr.status === 201, 'undo restore event', evr);
await req('DELETE', '/api/events/' + evId, undefined, admin);

sec('evento: local e hora do encontro para ir ao evento');
const meetupEvId = uuid();
const meetupEv = await req('POST', '/api/events', { id: meetupEvId, title: 'Rolê com Encontro', kind: 'Passeio', location: 'Serra', meetup_location: 'Sede do Clube', meetup_time: '07:00', event_date: '2027-02-10', start_time: '09:00' }, admin);
ok(meetupEv.status === 201 && meetupEv.data.meetup_location === 'Sede do Clube' && meetupEv.data.meetup_time === '07:00', 'encontro entra junto com o evento', meetupEv);
const meetupList = await req('GET', '/api/events?from=2027-02-09&to=2027-02-11', undefined, admin);
ok(meetupList.data.find(e => e.id === meetupEvId)?.meetup_location === 'Sede do Clube', 'encontro volta na lista de eventos', meetupList.data.map(e => e.meetup_location));
const meetupPatch = await req('PATCH', '/api/events/' + meetupEvId, { meetup_location: 'Posto da Rodovia', meetup_time: null }, admin);
ok(meetupPatch.status === 200 && meetupPatch.data.meetup_location === 'Posto da Rodovia' && meetupPatch.data.meetup_time === null, 'dá para trocar o ponto e limpar a hora', meetupPatch);
const meetupNone = await req('POST', '/api/events', { id: uuid(), title: 'Sem Encontro', kind: 'Festa', event_date: '2027-02-12' }, admin);
ok(meetupNone.status === 201 && meetupNone.data.meetup_location === null && meetupNone.data.meetup_time === null, 'evento sem encontro continua normal', meetupNone);
const meetupBadTime = await req('POST', '/api/events', { id: uuid(), title: 'Encontro Torto', kind: 'Passeio', event_date: '2027-02-13', meetup_time: '7:00' }, admin);
ok(meetupBadTime.status === 400 && meetupBadTime.data.error === 'invalid_input', 'hora do encontro fora de HH:MM é recusada', meetupBadTime);
const meetupLong = await req('PATCH', '/api/events/' + meetupEvId, { meetup_location: 'x'.repeat(201) }, admin);
ok(meetupLong.status === 400, 'ponto de encontro longo demais é recusado', meetupLong);
await req('DELETE', '/api/events/' + meetupEvId, undefined, admin);
await req('DELETE', '/api/events/' + meetupNone.data.id, undefined, admin);

sec('event dedup: same title + date discarded (flyer/manual both go through POST)');
const dupId = uuid();
const dupA = await req('POST', '/api/events', { id: dupId, title: 'Evento Duplicado', kind: 'Festa', event_date: '2026-12-21' }, admin);
ok(dupA.status === 201 && !dupA.data.duplicate, 'first event with this title+date created', dupA);
const dupB = await req('POST', '/api/events', { id: uuid(), title: '  evento   DUPLICADO ', kind: 'Passeio', event_date: '2026-12-21' }, admin);
ok(dupB.status === 200 && dupB.data.duplicate === true && dupB.data.id === dupId, 'case/whitespace-insensitive same title+date discarded', dupB);
const dupDiffDate = await req('POST', '/api/events', { id: uuid(), title: 'Evento Duplicado', kind: 'Festa', event_date: '2026-12-22' }, admin);
ok(dupDiffDate.status === 201 && !dupDiffDate.data.duplicate, 'same title different date is a new event', dupDiffDate);
const dupDiffTitle = await req('POST', '/api/events', { id: uuid(), title: 'Outro Evento', kind: 'Festa', event_date: '2026-12-21' }, admin);
ok(dupDiffTitle.status === 201 && !dupDiffTitle.data.duplicate, 'different title same date is a new event', dupDiffTitle);
await req('DELETE', '/api/events/' + dupId, undefined, admin);
await req('DELETE', '/api/events/' + dupDiffDate.data.id, undefined, admin);
await req('DELETE', '/api/events/' + dupDiffTitle.data.id, undefined, admin);

sec('flyer AI flow (local fake): intent -> upload -> complete -> parse -> event');
const intent = await req('POST', '/api/flyers', undefined, admin);
ok(intent.status === 201 && intent.data.id && intent.data.signedUrl, 'flyer intent + signedUrl', intent.data);
const flyerId = intent.data.id;
const up = await fetch(BASE + intent.data.signedUrl, { method: 'PUT', headers: { 'content-type': 'image/jpeg' }, body: JPEG });
ok(up.status === 200, 'upload PUT to signed url', { status: up.status });
const complete = await req('POST', '/api/flyers/' + flyerId + '/complete', undefined, admin);
ok(complete.status === 200 && complete.data.status === 'ready', 'complete -> ready', complete);
const parse = await req('POST', '/api/flyers/' + flyerId + '/parse', undefined, admin);
ok((parse.status === 200 && parse.data.status === 'parsed' && parse.data.extraction?.title) || parse.status === 202, 'parse -> parsed/202', parse);
let extraction = parse.data.extraction;
if (parse.status === 202) { const retry = await req('POST', '/api/flyers/' + flyerId + '/parse', undefined, admin); extraction = retry.data.extraction; ok(retry.data.status === 'parsed', 'parse retry parsed', retry); }
ok(extraction && extraction.event_date && extraction.location && extraction.title, 'extraction has title/date/location', extraction);
const evFromFlyer = await req('POST', '/api/events', { id: uuid(), title: extraction.title, kind: extraction.kind || 'Festa', location: extraction.location, event_date: extraction.event_date, start_time: extraction.start_time, source: 'ia', flyer_id: flyerId }, admin);
ok(evFromFlyer.status === 201 && evFromFlyer.data.source === 'ia' && evFromFlyer.data.flyer_id === flyerId, 'event from flyer source=ia', evFromFlyer.data);
const parseAgain = await req('POST', '/api/flyers/' + flyerId + '/parse', undefined, admin);
ok(parseAgain.status === 200 && parseAgain.data.status === 'parsed', 'parse idempotent (already parsed)', parseAgain);
const flyerDel = await req('DELETE', '/api/flyers/' + flyerId, undefined, admin);
ok(flyerDel.status === 200, 'delete flyer (storage.remove)', flyerDel);
await req('DELETE', '/api/events/' + evFromFlyer.data.id, undefined, admin);

sec('whatsapp agenda list (local: fails safe, no Deno secret)');
const wa = await req('POST', '/api/whatsapp/agenda', {}, admin);
// Sem o Secret do grupo e sem a chave no runtime o envio morre antes de tocar o WhatsApp; o nome exato
// depende de onde a chamada falha (falta de configuração x recusa do servidor), e os dois são controle de erro.
ok(wa.status === 502 && ['whatsapp_not_configured', 'whatsapp_unavailable'].includes(wa.data.error), 'whatsapp list endpoint fails safe locally', wa);

// A ata sai do encerramento, mas o envio ao grupo é consequência: sem chave nada é enviado e a reunião continua encerrada.
sec('ata da reunião vai ao grupo no encerramento');
const ataMeet = uuid();
const ataCreated = await req('POST', '/api/meetings', { id: ataMeet, title: 'Reunião de Ata', kind: 'Extraordinária', location: 'Sede', scheduled_at: '2026-12-10T22:00:00.000Z' }, admin);
ok(ataCreated.status === 201, 'reunião da ata criada', ataCreated.status);
await req('POST', `/api/meetings/${ataMeet}/start`, undefined, admin);
const ataRoster = (await req('GET', '/api/members', undefined, admin)).data.filter(m => m.active);
await req('POST', `/api/meetings/${ataMeet}/pauta`, { title: 'Reforma da sede', description: 'Cobertura nova.', status: 'aprovado', decision: 'Aprovada por unanimidade.' }, admin);
await req('POST', `/api/meetings/${ataMeet}/attendance`, { member_id: ataRoster[0].id, status: 'presente' }, admin);
await req('POST', `/api/meetings/${ataMeet}/attendance`, { member_id: ataRoster[1].id, status: 'ausente', justificativa: 'Trabalho noturno.' }, admin);
const ataDetail = await req('GET', '/api/meetings/' + ataMeet, undefined, admin);
const ataSaved = await req('PATCH', '/api/meetings/' + ataMeet, {
  version: ataDetail.data.meeting.version,
  ata_abertura: 'Reunião aberta às 19h com quórum.',
  ata_encerramento: 'Nada mais a tratar, reunião encerrada.',
  ata_topicos: [{ titulo: 'Caixa do clube', texto: 'Saldo apresentado e aprovado.' }],
}, admin);
ok(ataSaved.status === 200, 'ata gravada na reunião', ataSaved.status);
const ataSemId = await req('POST', '/api/whatsapp/ata', {}, admin);
ok(ataSemId.status === 400 && ataSemId.data.error === 'invalid_input', 'botão da ata exige meeting_id', ataSemId.data?.error);
const ataFantasma = await req('POST', '/api/whatsapp/ata', { meeting_id: uuid() }, admin);
ok(ataFantasma.status === 404, 'ata de reunião que não existe cai em 404', ataFantasma.status);
const ataManual = await req('POST', '/api/whatsapp/ata', { meeting_id: ataMeet }, admin);
ok(ataManual.status === 502 && ['whatsapp_not_configured', 'whatsapp_unavailable'].includes(ataManual.data?.error), 'envio manual da ata falha seguro sem chave', ataManual.data?.error);
const ataFim = await req('POST', `/api/meetings/${ataMeet}/end`, undefined, admin);
ok(ataFim.status === 200 && ataFim.data.status === 'encerrada', 'encerramento continua 200 com o WhatsApp desligado', ataFim.data?.status);
ok(ataFim.data.ata === null, 'sem EVO_API_KEY a ata não é enviada (ata=null)', ataFim.data?.ata);
const { meetingAtaMessage } = await import('../functions/whatsapp.mjs');
const ataTexto = meetingAtaMessage({
  meeting: { title: 'Reunião de Ata', kind: 'Extraordinária', location: 'Sede', scheduled_at: '2026-12-10T22:00:00.000Z', ata_abertura: 'Reunião aberta às 19h com quórum.', ata_encerramento: 'Nada mais a tratar, reunião encerrada.', ata_topicos: [{ titulo: 'Caixa do clube', texto: 'Saldo apresentado e aprovado.' }] },
  pauta: [{ title: 'Reforma da sede', description: 'Cobertura nova.', decision: 'Aprovada por unanimidade.', status: 'aprovado' }],
  roster: [{ id: 'm1', name: 'NEGO', nickname: null }, { id: 'm2', name: 'BOB', nickname: 'Bobinho' }],
  attendance: [{ member_id: 'm1', status: 'presente' }, { member_id: 'm2', status: 'ausente', justificativa: 'Trabalho noturno.' }],
});
ok(ataTexto.includes('*ATA — Reunião de Ata*') && ataTexto.includes('Data: 10/12/2026'), 'cabeçalho da ata no grupo', ataTexto.split('\n').slice(0, 3));
ok(ataTexto.includes('- NEGO — Presente') && ataTexto.includes('- BOB (Bobinho) — Ausente (motivo: Trabalho noturno.)'), 'chamada com rótulos do app', ataTexto);
ok(ataTexto.includes('1. Reforma da sede — Aprovado') && ataTexto.includes('Decisão: Aprovada por unanimidade.'), 'pauta com decisão', ataTexto);
ok(ataTexto.includes('➤ TÓPICO 1 — Caixa do clube') && ataTexto.includes('Saldo apresentado e aprovado.'), 'tópicos da ata', ataTexto);
ok(ataTexto.trimEnd().endsWith('Nada mais a tratar, reunião encerrada.'), 'encerramento fecha a ata', ataTexto.split('\n').slice(-2));
await req('DELETE', '/api/meetings/' + ataMeet, undefined, admin);

sec('cleanup test meeting + summary baseline');
const meetDel = await req('DELETE', '/api/meetings/' + meetId, undefined, admin);
ok(meetDel.status === 200, 'delete meeting cascade', meetDel);
const detailGone = await req('GET', '/api/meetings/' + meetId, undefined, admin);
ok(detailGone.status === 404, 'meeting gone 404', detailGone);
const sumF = await req('GET', '/api/summary', undefined, admin);
ok(sumF.status === 200 && sumF.data.activeMembers === 18 && sumF.data.meetingsTotal === 2, 'summary back to seed baseline', sumF.data);

sec('users: admin creates invite + member first access');
const guestId = uuid();
const created = await req('POST', '/api/users', { id: guestId, name: GUEST.name }, admin);
ok(created.status === 201 && created.data.user.status === 'pendente' && created.data.user.level === 'membro' && /^[A-Za-z0-9_-]{43}$/.test(created.data.invite_token), 'create user pendente + invite token', created.data);
const token1 = created.data.invite_token;
const usersList = await req('GET', '/api/users', undefined, admin);
ok(usersList.status === 200 && usersList.data.length === 2, 'users list has admin + guest', usersList.data?.map(u => u.name));
const peek = await req('GET', '/api/auth/invite?token=' + token1);
ok(peek.status === 200 && peek.data.name === GUEST.name && peek.data.email === null, 'invite peek name + no email', peek);
const accept = await req('POST', '/api/auth/accept-invite', { token: token1, email: GUEST.email, password: GUEST.password }, member);
ok(accept.status === 200 && accept.data.level === 'membro' && accept.data.email === GUEST.email, 'accept invite -> ativo membro', accept);
const reuse = await req('POST', '/api/auth/accept-invite', { token: token1, email: 'outro@carniceiros.mc', password: 'SenhaQualquer1' });
ok(reuse.status === 400 && reuse.data.error === 'invite_invalid', 'invite single-use', reuse);
const peekUsed = await req('GET', '/api/auth/invite?token=' + token1);
ok(peekUsed.status === 400, 'used invite peek 400', peekUsed);
const badToken = await req('GET', '/api/auth/invite?token=abc');
ok(badToken.status === 400 && badToken.data.error === 'invite_invalid', 'malformed token 400', badToken);

sec('member is read-only everywhere');
const gMe = await req('GET', '/api/me', undefined, member);
ok(gMe.status === 200 && gMe.data.level === 'membro', 'member /api/me', gMe);
const gMembers = await req('GET', '/api/members', undefined, member);
ok(gMembers.status === 200 && gMembers.data.length === 18, 'member reads club members', gMembers.status);
const gSummary = await req('GET', '/api/summary', undefined, member);
ok(gSummary.status === 200 && gSummary.data.activeMembers === 18, 'member reads summary', gSummary.status);
const gWrite = await req('POST', '/api/members', { id: uuid(), name: 'Proibido', patch: 'FULL PATCH' }, member);
ok(gWrite.status === 403 && gWrite.data.error === 'forbidden', 'member create member 403', gWrite);
const gPatch = await req('PATCH', '/api/members/' + gMembers.data[0].id, { active: false }, member);
ok(gPatch.status === 403, 'member patch member 403', gPatch);
const gDelete = await req('DELETE', '/api/members/' + gMembers.data[0].id, undefined, member);
ok(gDelete.status === 403, 'member delete member 403', gDelete);
const gMeeting = await req('POST', '/api/meetings', { id: uuid(), title: 'Proibida', kind: 'Ordinária', scheduled_at: '2026-12-15T23:00:00.000Z' }, member);
ok(gMeeting.status === 403, 'member create meeting 403', gMeeting);
const gEvent = await req('POST', '/api/events', { id: uuid(), title: 'Proibido', kind: 'Festa', event_date: '2026-12-20' }, member);
ok(gEvent.status === 403, 'member create event 403', gEvent);
const gWhats = await req('POST', '/api/whatsapp/agenda', {}, member);
ok(gWhats.status === 403, 'member whatsapp send 403', gWhats);
const gFlyer = await req('POST', '/api/flyers', undefined, member);
ok(gFlyer.status === 201 && gFlyer.data.id, 'member flyer intent 201 (todos os membros adicionam panfleto)', gFlyer);
const gFlyerDel = await req('DELETE', '/api/flyers/' + gFlyer.data.id, undefined, member);
ok(gFlyerDel.status === 403, 'member cannot delete flyer 403 (sem poder de excluir)', gFlyerDel);
const gSeed = await req('POST', '/api/seed', undefined, member);
ok(gSeed.status === 403, 'member seed 403', gSeed);
const gUsers = await req('GET', '/api/users', undefined, member);
ok(gUsers.status === 403, 'member users list 403', gUsers);
const gCreateUser = await req('POST', '/api/users', { id: uuid(), name: 'Proibido' }, member);
ok(gCreateUser.status === 403, 'member create user 403', gCreateUser);

sec('login + logout + block/unblock');
const logout = await req('POST', '/api/auth/logout', undefined, member);
ok(logout.status === 200, 'logout 200', logout);
const afterLogout = await req('GET', '/api/me', undefined, member);
ok(afterLogout.status === 401, 'session gone after logout', afterLogout);
const wrongPass = await req('POST', '/api/auth/login', { email: GUEST.email, password: 'senhaerrada1' });
ok(wrongPass.status === 401 && wrongPass.data.error === 'invalid_credentials', 'wrong password 401', wrongPass);
const login1 = await req('POST', '/api/auth/login', { email: GUEST.email, password: GUEST.password }, member);
ok(login1.status === 200 && login1.data.level === 'membro', 'login member 200', login1);
const block = await req('PATCH', '/api/users/' + guestId, { status: 'bloqueado' }, admin);
ok(block.status === 200 && block.data.status === 'bloqueado', 'admin blocks user', block);
const blockedMe = await req('GET', '/api/me', undefined, member);
ok(blockedMe.status === 401, 'blocked session revoked', blockedMe);
const blockedLogin = await req('POST', '/api/auth/login', { email: GUEST.email, password: GUEST.password });
ok(blockedLogin.status === 403 && blockedLogin.data.error === 'account_blocked', 'blocked login 403', blockedLogin);
const unblock = await req('PATCH', '/api/users/' + guestId, { status: 'ativo' }, admin);
ok(unblock.status === 200 && unblock.data.status === 'ativo', 'admin unblocks user', unblock);
const login2 = await req('POST', '/api/auth/login', { email: GUEST.email, password: GUEST.password }, member);
ok(login2.status === 200, 'login after unblock', login2);

sec('password reset via new invite');
const regen = await req('POST', '/api/users/' + guestId + '/invite', undefined, admin);
ok(regen.status === 200 && /^[A-Za-z0-9_-]{43}$/.test(regen.data.invite_token), 'regenerate invite', regen);
const token2 = regen.data.invite_token;
const resetRevoked = await req('GET', '/api/me', undefined, member);
ok(resetRevoked.status === 401, 'reset revokes sessions', resetRevoked);
const peek2 = await req('GET', '/api/auth/invite?token=' + token2);
ok(peek2.status === 200 && peek2.data.email === GUEST.email, 'reset peek keeps email', peek2);
const accept2 = await req('POST', '/api/auth/accept-invite', { token: token2, password: 'NovaSenha456' }, member);
ok(accept2.status === 200 && accept2.data.email === GUEST.email, 'accept reset (email kept)', accept2);
const oldPass = await req('POST', '/api/auth/login', { email: GUEST.email, password: GUEST.password });
ok(oldPass.status === 401, 'old password rejected', oldPass);
const newPass = await req('POST', '/api/auth/login', { email: GUEST.email, password: 'NovaSenha456' }, member);
ok(newPass.status === 200, 'new password works', newPass);

sec('admin self-guard + delete user');
const selfInvite = await req('POST', '/api/users/' + me.data.id + '/invite', undefined, admin);
ok(selfInvite.status === 404, 'admin cannot reset own invite via route', selfInvite);
const delUser = await req('DELETE', '/api/users/' + guestId, undefined, admin);
ok(delUser.status === 200, 'admin deletes user', delUser);
const deletedMe = await req('GET', '/api/me', undefined, member);
ok(deletedMe.status === 401, 'deleted user session invalid', deletedMe);
const usersAfter = await req('GET', '/api/users', undefined, admin);
ok(usersAfter.data.length === 1 && usersAfter.data[0].level === 'admin', 'only admin remains', usersAfter.data);

sec('login rate limit (fixed window)');
let limited = null;
for (let i = 0; i < 11; i++) {
  limited = await req('POST', '/api/auth/login', { email: 'limite@test.local', password: 'qualquer123' });
  if (limited.status === 429) break;
}
ok(limited.status === 429 && limited.data.error === 'rate_limited', '11th login attempt 429', limited);

sec('admin logout + login roundtrip');
const adminLogout = await req('POST', '/api/auth/logout', undefined, admin);
ok(adminLogout.status === 200, 'admin logout', adminLogout);
const adminBack = await req('POST', '/api/auth/login', { email: BOB.email, password: BOB.password }, admin);
ok(adminBack.status === 200 && adminBack.data.level === 'admin', 'admin login roundtrip', adminBack);
const finalSum = await req('GET', '/api/summary', undefined, admin);
ok(finalSum.status === 200 && finalSum.data.activeMembers === 18, 'club data intact after auth flows', finalSum.data);

sec('event RSVP: self confirm + admin manual + guards');
const roster = (await req('GET', '/api/members', undefined, admin)).data;
const linkMember = roster.find(m => m.active);
const otherMember = roster.find(m => m.active && m.id !== linkMember.id);
const rsvpEvId = uuid();
const rsvpEv = await req('POST', '/api/events', { id: rsvpEvId, title: 'Evento RSVP', kind: 'Festa', event_date: '2026-12-28', start_time: '21:00' }, admin);
ok(rsvpEv.status === 201, 'create RSVP event', rsvpEv);
const rsvpUserId = uuid();
const rsvpUser = await req('POST', '/api/users', { id: rsvpUserId, name: linkMember.name, member_id: linkMember.id }, admin);
ok(rsvpUser.status === 201 && rsvpUser.data.user.member_id === linkMember.id, 'create user linked to member', rsvpUser.data);
const rsvpMember = jar();
const rsvpAccept = await req('POST', '/api/auth/accept-invite', { token: rsvpUser.data.invite_token, email: 'rsvp@carniceiros.mc', password: 'SenhaRsvp123' }, rsvpMember);
ok(rsvpAccept.status === 200, 'linked member first access', rsvpAccept);
const rsvpMe = await req('GET', '/api/me', undefined, rsvpMember);
ok(rsvpMe.status === 200 && rsvpMe.data.member_id === linkMember.id, 'linked session exposes member_id', rsvpMe);
const selfConfirm = await req('POST', '/api/events/' + rsvpEvId + '/rsvp', { status: 'confirmado' }, rsvpMember);
ok(selfConfirm.status === 200 && selfConfirm.data.member_id === linkMember.id && selfConfirm.data.status === 'confirmado', 'self confirm presence', selfConfirm);
const selfAgain = await req('POST', '/api/events/' + rsvpEvId + '/rsvp', { status: 'confirmado' }, rsvpMember);
ok(selfAgain.status === 200 && selfAgain.data.id === selfConfirm.data.id, 'self confirm upserts same row', selfAgain);
const selfCancel = await req('POST', '/api/events/' + rsvpEvId + '/rsvp', { status: 'ausente' }, rsvpMember);
ok(selfCancel.status === 200 && selfCancel.data.status === 'ausente', 'self mark ausente', selfCancel);
const rsvpList1 = await req('GET', '/api/rsvp', undefined, rsvpMember);
ok(rsvpList1.status === 200 && rsvpList1.data.some(r => r.event_id === rsvpEvId && r.status === 'ausente'), 'rsvp list reflects ausente', rsvpList1.data);
const adminSet = await req('PUT', '/api/events/' + rsvpEvId + '/rsvp', { member_id: otherMember.id, status: 'confirmado' }, admin);
ok(adminSet.status === 200 && adminSet.data.member_id === otherMember.id && adminSet.data.status === 'confirmado', 'admin manual confirm', adminSet);
const adminRemove = await req('PUT', '/api/events/' + rsvpEvId + '/rsvp', { member_id: otherMember.id, status: 'remover' }, admin);
ok(adminRemove.status === 200 && adminRemove.data.removed === true, 'admin remove presence', adminRemove);
const forbiddenPut = await req('PUT', '/api/events/' + rsvpEvId + '/rsvp', { member_id: otherMember.id, status: 'confirmado' }, rsvpMember);
ok(forbiddenPut.status === 403, 'member cannot admin-set RSVP', forbiddenPut);
const noLink = await req('POST', '/api/events/' + rsvpEvId + '/rsvp', { status: 'confirmado' }, admin);
ok(noLink.status === 403 && noLink.data.error === 'no_member_link', 'admin without member link cannot self-RSVP', noLink);
const rsvpAlertOk = await req('POST', '/api/events/' + rsvpEvId + '/rsvp', { status: 'confirmado' }, rsvpMember);
ok(rsvpAlertOk.status === 200 && rsvpAlertOk.data.status === 'confirmado', 'RSVP grava com o alerta de WhatsApp desligado', rsvpAlertOk);
const waConfirm = await req('POST', '/api/whatsapp/agenda', {}, admin);
ok(waConfirm.status === 502 && ['whatsapp_not_configured', 'whatsapp_unavailable'].includes(waConfirm.data.error), 'agenda with confirmados fails safe locally', waConfirm);

sec('meeting self presence (agenda)');
const selfMeetId = uuid();
const selfMeet = await req('POST', '/api/meetings', { id: selfMeetId, title: 'Reunião com presença própria', kind: 'Ordinária', location: 'Sede', scheduled_at: '2027-01-10T22:00:00.000Z' }, admin);
ok(selfMeet.status === 201, 'create meeting for self presence', selfMeet);
const att0 = await req('GET', '/api/attendance', undefined, rsvpMember);
ok(att0.status === 200 && Array.isArray(att0.data) && att0.data.every(a => a.member_id === linkMember.id), 'attendance list only own rows', att0.data);
const selfNoLink = await req('POST', '/api/meetings/' + selfMeetId + '/attendance/self', { status: 'presente' }, admin);
ok(selfNoLink.status === 403 && selfNoLink.data.error === 'no_member_link', 'member-less account cannot self-attend', selfNoLink);
const attP = await req('POST', '/api/meetings/' + selfMeetId + '/attendance/self', { status: 'presente' }, rsvpMember);
ok((attP.status === 200 || attP.status === 201) && attP.data.status === 'presente' && attP.data.member_id === linkMember.id, 'self presente without admin guard', attP);
const attP2 = await req('POST', '/api/meetings/' + selfMeetId + '/attendance/self', { status: 'presente' }, rsvpMember);
ok(attP2.status === 200 && attP2.data.id === attP.data.id, 'self presente upserts same row', attP2);
const attNoReason = await req('POST', '/api/meetings/' + selfMeetId + '/attendance/self', { status: 'ausente' }, rsvpMember);
ok(attNoReason.status === 400 && attNoReason.data.error === 'justificativa_required', 'self ausente exige justificativa', attNoReason);
const attBlankReason = await req('POST', '/api/meetings/' + selfMeetId + '/attendance/self', { status: 'ausente', justificativa: '   \n ' }, rsvpMember);
ok(attBlankReason.status === 400 && attBlankReason.data.error === 'justificativa_required', 'justificativa em branco não vale', attBlankReason);
const attA = await req('POST', '/api/meetings/' + selfMeetId + '/attendance/self', { status: 'ausente', justificativa: '  Viajo naquele dia, chego só no sábado.  ' }, rsvpMember);
ok(attA.status === 200 && attA.data.status === 'ausente' && attA.data.id === attP.data.id && attA.data.justificativa === 'Viajo naquele dia, chego só no sábado.', 'self ausente grava o motivo ajustado', attA);
const attLong = await req('POST', '/api/meetings/' + selfMeetId + '/attendance/self', { status: 'ausente', justificativa: 'x'.repeat(400) }, rsvpMember);
ok(attLong.status === 200 && attLong.data.justificativa.length === 280, 'justificativa limitada a 280 caracteres', { len: attLong.data.justificativa?.length });
const adminAttPresente = await req('POST', '/api/meetings/' + selfMeetId + '/attendance', { member_id: linkMember.id, status: 'presente' }, admin);
ok(adminAttPresente.status === 200 && adminAttPresente.data.justificativa === 'x'.repeat(280), 'chamada da diretoria continua sem exigir motivo', adminAttPresente);
const attBack = await req('POST', '/api/meetings/' + selfMeetId + '/attendance/self', { status: 'ausente', justificativa: 'Consulta médica marcada antes.' }, rsvpMember);
ok(attBack.status === 200 && attBack.data.justificativa === 'Consulta médica marcada antes.', 'membro reescreve o próprio motivo', attBack);
const attB = await req('POST', '/api/meetings/' + selfMeetId + '/attendance/self', { status: 'presente' }, rsvpMember);
ok(attB.status === 200 && !attB.data.justificativa, 'presente limpa a justificativa', attB);
const attBogus = await req('POST', '/api/meetings/' + selfMeetId + '/attendance/self', { status: 'justificado' }, rsvpMember);
ok(attBogus.status === 200 && attBogus.data.status === 'presente', 'self presence rejects justificado to presente', attBogus);
const attList = await req('GET', '/api/attendance', undefined, rsvpMember);
ok(attList.data.some(a => a.meeting_id === selfMeetId && a.status === 'presente'), 'attendance list reflects self row', attList.data);
const attOther = await req('GET', '/api/attendance', undefined, admin);
ok(attOther.status === 200 && attOther.data.length === 0, 'attendance list empty without member link', attOther.data);
const attReasonDetail = await req('POST', '/api/meetings/' + selfMeetId + '/attendance/self', { status: 'ausente', justificativa: 'Abatido, fico de repouso.' }, rsvpMember);
ok(attReasonDetail.status === 200 && attReasonDetail.data.justificativa === 'Abatido, fico de repouso.', 'motivo gravado para leitura na chamada', attReasonDetail);
const selfMeetDetail = await req('GET', '/api/meetings/' + selfMeetId, undefined, admin);
ok(selfMeetDetail.data.attendance.length === 1 && selfMeetDetail.data.attendance[0].status === 'ausente' && selfMeetDetail.data.attendance[0].justificativa === 'Abatido, fico de repouso.', 'justificativa visível na chamada da ata', selfMeetDetail.data.attendance);

sec('whatsapp invite link to member phone');
const invMemberId = uuid();
const invMember = await req('POST', '/api/members', { id: invMemberId, name: 'Teste Whats', patch: 'FULL PATCH', phone: '(11) 98888-7777' }, admin);
ok(invMember.status === 201, 'create member with phone', invMember);
const invUserId = uuid();
const invUser = await req('POST', '/api/users', { id: invUserId, name: 'Teste Whats', member_id: invMemberId }, admin);
const invUrl = 'https://carniceiros.qoder.site/?convite=' + invUser.data.invite_token;
const noPhone = await req('POST', '/api/whatsapp/invite', { member_id: linkMember.id, url: invUrl }, admin);
ok(noPhone.status === 400 && noPhone.data.error === 'phone_required', 'invite without phone 400', noPhone);
const badScheme = await req('POST', '/api/whatsapp/invite', { member_id: invMemberId, url: 'http://carniceiros.qoder.site/?convite=' + invUser.data.invite_token }, admin);
ok(badScheme.status === 400 && badScheme.data.error === 'invalid_input', 'invite http url rejected', badScheme);
const badTokenUrl = await req('POST', '/api/whatsapp/invite', { member_id: invMemberId, url: 'https://carniceiros.qoder.site/?convite=abc' }, admin);
ok(badTokenUrl.status === 400, 'invite short token rejected', badTokenUrl);
const sendInvite = await req('POST', '/api/whatsapp/invite', { member_id: invMemberId, url: invUrl }, admin);
ok(sendInvite.status === 502 && sendInvite.data.error === 'whatsapp_unavailable', 'invite send fails safe locally', sendInvite);
const forbiddenInvite = await req('POST', '/api/whatsapp/invite', { member_id: invMemberId, url: invUrl }, rsvpMember);
ok(forbiddenInvite.status === 403, 'member cannot send invite', forbiddenInvite);
const forbiddenAta = await req('POST', '/api/whatsapp/ata', { meeting_id: uuid() }, rsvpMember);
ok(forbiddenAta.status === 403 && forbiddenAta.data.error === 'forbidden', 'member cannot send ata to the group', forbiddenAta);

sec('agenda message + phone normalization (unit)');
const { agendaListMessage, agenda2027Group, agendaJanelaLegenda, eventSummary, meetingWhenLine, normalizePhone, presenceAlertMessage, rsvpAlertMessage, sendAgendaJanelaTexto } = await import('../functions/whatsapp.mjs');
const msg = agendaListMessage([{ id: 'e1', title: 'Festa', kind: 'Festa', event_date: '2026-12-28', start_time: '21:00', location: 'Sede' }], { e1: ['ARTUR', 'BOB'] });
ok(msg.includes('Confirmados (2)') && msg.includes('• ARTUR') && msg.includes('• BOB'), 'agenda lists confirmed names in a column', msg);
ok(msg.includes('🎉') && msg.includes('28/12/2026  ·  21:00  ·  Sede'), 'agenda message keeps one emoji per event', msg);
ok(!msg.includes('📅') && !msg.includes('🕒') && !msg.includes('📍') && !msg.includes('✅'), 'agenda message drops the per-field emojis', msg);
ok(msg.split('\n').filter(l => l.trim()).every(l => (l.match(/[\u{1F300}-\u{1FAFF}]/gu) || []).length <= 1), 'agenda message uses at most one emoji per line', msg);
const resumo = eventSummary({ title: 'Rodada da Serra', kind: 'Passeio', event_date: '2027-01-05', start_time: '08:00', end_time: '12:00', location: 'Serra', description: 'Concentração na sede.', source: 'manual' });
ok(resumo.includes('🏍️ *Rodada da Serra*') && resumo.includes('05/01/2027  ·  08:00 às 12:00  ·  Serra') && !/[📅🕒📍✅]/u.test(resumo), 'event summary is one light line per event', resumo);
const msgMeet = agendaListMessage([{ id: 'e1', title: 'Festa', kind: 'Festa', event_date: '2026-12-28', start_time: '21:00', location: 'Sede', meetup_time: '20:30', meetup_location: 'Posto da Rodovia' }], {});
ok(msgMeet.includes('🚏 encontro 20:30 · Posto da Rodovia'), 'lista do WhatsApp traz o encontro', msgMeet);
const resumoMeet = eventSummary({ title: 'Rolê', kind: 'Passeio', event_date: '2027-01-05', start_time: '08:00', location: 'Serra', meetup_time: '07:00', meetup_location: 'Sede', source: 'manual' });
ok(resumoMeet.includes('🚏 encontro 07:00 · Sede'), 'resumo de evento novo traz o encontro', resumoMeet);
ok([msgMeet, resumoMeet].every(m => m.split('\n').filter(l => l.trim()).every(l => (l.match(/[\u{1F300}-\u{1FAFF}]/gu) || []).length <= 1)), 'encontro mantém no máximo um emoji por linha', msgMeet);
const alertEv = { title: 'Churrasco de fim de ano', kind: 'Festa', event_date: '2026-12-20', start_time: '16:00', location: 'Sede', meetup_time: '15:00', meetup_location: 'Posto da Bandeirantes' };
const alertIn = rsvpAlertMessage({ memberName: 'ARTUR', event: alertEv, status: 'confirmado', counts: { confirmado: 3, ausente: 1 } });
ok(alertIn.includes('✅ *ARTUR* vai ao evento') && alertIn.includes('*Churrasco de fim de ano*') && alertIn.includes('20/12/2026  ·  16:00  ·  Sede'), 'alerta de presença traz nome e evento', alertIn);
ok(alertIn.includes('🚏 encontro 15:00 · Posto da Bandeirantes') && alertIn.includes('_3 confirmados · 1 ausentes_'), 'alerta leva o encontro e a contagem', alertIn);
const alertOut = rsvpAlertMessage({ memberName: 'ARTUR', event: alertEv, status: 'ausente', counts: {} });
ok(alertOut.includes('❌ *ARTUR* não vai ao evento') && alertOut.includes('_0 confirmados · 0 ausentes_'), 'alerta de ausência é outro texto', alertOut);
ok(rsvpAlertMessage({ memberName: 'ARTUR', event: alertEv, status: 'pendente' }) === '', 'status fora do RSVP não gera alerta');
ok([alertIn, alertOut].every(m => m.split('\n').filter(l => l.trim()).every(l => (l.match(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu) || []).length <= 1)), 'alerta mantém no máximo um emoji por linha', alertIn);
const alertMeetEv = { ...alertEv, kind: 'Reunião' };
ok(rsvpAlertMessage({ memberName: 'ARTUR', event: alertMeetEv, status: 'confirmado', counts: { confirmado: 2 } }) === '', 'reunião confirmada não gera alerta de agenda', '');
ok(rsvpAlertMessage({ memberName: 'ARTUR', event: alertMeetEv, status: 'ausente', counts: { confirmado: 2, ausente: 1 } }).includes('❌ *ARTUR* não vai ao evento'), 'reunião com ausência continua alertando', '');
const presMeet = { title: 'Reunião ordinária', kind: 'Ordinária', location: 'Sede', scheduled_at: '2027-01-10T22:00:00.000Z' };
ok(meetingWhenLine(presMeet) === '10/01/2027  ·  19:00  ·  Sede', 'scheduled_at vira horário de Brasília', meetingWhenLine(presMeet));
ok(presenceAlertMessage({ memberName: 'ARTUR', meeting: presMeet, status: 'presente', counts: { presente: 4, ausente: 2 } }) === '', 'presença confirmada na reunião não gera alerta', '');
const presOut = presenceAlertMessage({ memberName: 'ARTUR', meeting: presMeet, status: 'ausente', justificativa: 'Abatido, fico de repouso.', counts: { presente: 4, ausente: 2 } });
ok(presOut.includes('❌ *ARTUR* não vai à reunião') && presOut.includes('10/01/2027  ·  19:00  ·  Sede') && presOut.includes('_4 presentes · 2 ausentes_') && presOut.includes('*Carniceiros MC · presença na agenda*'), 'ausência de reunião traz nome, horário de Brasília, placar e o mesmo cabeçalho', presOut);
ok(presOut.includes('📝 Abatido, fico de repouso.'), 'alerta de ausência traz a justificativa', presOut);
ok(!presenceAlertMessage({ memberName: 'ARTUR', meeting: presMeet, status: 'ausente', counts: {} }).includes('📝'), 'ausência sem motivo não linha vazia de emoji', '');
ok(presOut.split('\n').filter(l => l.trim()).every(l => (l.match(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu) || []).length <= 1), 'alerta de reunião mantém no máximo um emoji por linha', presOut);
ok(presenceAlertMessage({ memberName: 'ARTUR', meeting: presMeet, status: 'justificado' }) === '', 'justificado não gera alerta de presença', '');
const { agendaEmail, eventEmail } = await import('../functions/email.mjs');
const meetMail = agendaEmail([{ id: 'e1', title: 'Festa', kind: 'Festa', event_date: '2026-12-28', start_time: '21:00', location: 'Sede', meetup_time: '20:30', meetup_location: 'Posto' }], {});
ok(meetMail.text.includes('🚏 Encontro: 20:30 · Posto') && meetMail.html.includes('Encontro: 20:30'), 'agenda por e-mail traz o encontro', meetMail.text);
const meetOneMail = eventEmail({ title: 'Festa', kind: 'Festa', event_date: '2026-12-28', start_time: '21:00', location: 'Sede', meetup_time: '20:30', meetup_location: 'Posto' });
ok(meetOneMail.text.includes('🚏 Encontro: 20:30 · Posto'), 'e-mail do evento novo traz o encontro', meetOneMail.text);
ok(normalizePhone('(11) 98888-7777') === '5511988887777', 'normalizePhone BR local -> 55', normalizePhone('(11) 98888-7777'));
ok(normalizePhone('5511988887777') === '5511988887777', 'normalizePhone full kept', normalizePhone('5511988887777'));
ok(normalizePhone('123') === null && normalizePhone(null) === null, 'normalizePhone invalid -> null', null);

const shortEvents = Array.from({ length: 5 }, (_, i) => ({ id: `s${i}`, title: `Evento ${i + 1}`, kind: 'Festa', event_date: `2027-0${i + 1}-10`, start_time: '20:00', location: 'Sede' }));
async function withDeno(env, run) {
  const prevDeno = globalThis.Deno, prevFetch = globalThis.fetch;
  globalThis.Deno = { env: { get: n => env[n] ?? null } };
  const sent = [];
  try {
    return { result: await run(sent), sent };
  } finally {
    if (prevDeno) globalThis.Deno = prevDeno; else delete globalThis.Deno;
    globalThis.fetch = prevFetch;
  }
}
async function capturingFetch(sent, okResponse = true) {
  globalThis.fetch = async (url, init) => {
    sent.push({ url: String(url), body: JSON.parse(init.body) });
    if (!okResponse) return { ok: false, status: 500 };
    return { ok: true, status: 200, json: async () => ({}) };
  };
}
const shortEmpty = await withDeno({}, async () => { try { await sendAgendaJanelaTexto(shortEvents, {}); return 'enviou'; } catch (e) { return e.message; } });
ok(shortEmpty.result === 'whatsapp_not_configured', 'plano B do AGENDA 2027 sem secret avisa que não está configurado', shortEmpty);
const shortNoKey = await withDeno({ WHATSAPP_AGENDA2027_JID: 'grupo-teste@g.us' }, async () => { try { await sendAgendaJanelaTexto(shortEvents, {}); return 'enviou'; } catch (e) { return e.message; } });
ok(shortNoKey.result === 'whatsapp_not_configured', 'plano B sem EVO_API_KEY falha em vez de silenciar', shortNoKey);
const grupoLido = await withDeno({ WHATSAPP_AGENDA2027_JID: 'grupo-teste@g.us' }, () => agenda2027Group());
ok(grupoLido.result === 'grupo-teste@g.us', 'o JID do AGENDA 2027 vem do secret, nunca do código', grupoLido);
const shortOk = await withDeno({ EVO_BASE_URL: 'https://evo.test', EVO_API_KEY: 'test-key', WHATSAPP_AGENDA2027_JID: 'grupo-teste@g.us' }, async (sent) => {
  await capturingFetch(sent);
  return sendAgendaJanelaTexto(shortEvents, { s0: ['ARTUR', 'BOB'] });
});
ok(shortOk.result === 4 && shortOk.sent.length === 1 && shortOk.sent[0].body.number === 'grupo-teste@g.us', 'plano B manda exatamente os 4 próximos no JID do secret', shortOk);
const shortBody = shortOk.sent[0].body.text;
ok(shortBody.includes('Evento 1') && shortBody.includes('Evento 4') && !shortBody.includes('Evento 5') && shortBody.includes('Agenda Carniceiros MC'), 'plano B mantém o formato da lista da agenda', shortBody);
const shortNoBase = await withDeno({ EVO_API_KEY: 'test-key', WHATSAPP_AGENDA2027_JID: 'grupo-teste@g.us' }, async () => { try { await sendAgendaJanelaTexto(shortEvents, {}); return 'enviou'; } catch (e) { return e.message; } });
ok(shortNoBase.result === 'whatsapp_not_configured', 'sem EVO_BASE_URL o plano B falha em vez de procurar túnel herdado', shortNoBase);
const shortFive = await withDeno({ EVO_BASE_URL: 'https://evo.test', EVO_API_KEY: 'test-key', WHATSAPP_AGENDA2027_JID: 'g@g.us' }, async (sent) => {
  await capturingFetch(sent, false);
  try { await sendAgendaJanelaTexto(shortEvents.slice(0, 2), {}); return 'enviou'; } catch (e) { return e.message; }
});
ok(shortFive.result === 'whatsapp_send_failed', 'plano B com a Evolution fora do ar propaga a falha para a trava', shortFive);
// No AGENDA 2027 a imagem é o recado: a legenda é só o rótulo, sem título de evento e sem lista repetida.
const legenda = agendaJanelaLegenda(shortEvents.slice(0, 4));
ok(legenda === '*PRÓXIMOS 4 EVENTOS* -\nMENSAGEM AUTOMÁTICA: CENTRAL CARNICEIROS MC', 'legenda é só o rótulo pedido', legenda);
ok(!legenda.includes('Evento 1') && !legenda.includes('confirmad'), 'legenda não repete o que a imagem já mostra', legenda);
const legendaUnica = agendaJanelaLegenda([shortEvents[0]]);
ok(legendaUnica.startsWith('*PRÓXIMO EVENTO* -') && legendaUnica.split('\n').length === 2, 'legenda de um compromisso só vai para o singular', legendaUnica);
ok([legenda, legendaUnica].every(m => m.split('\n').filter(l => l.trim()).every(l => (l.match(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu) || []).length === 0)), 'legenda vai limpa, sem emoji', legenda);

sec('agenda add permission: leadership cargo (conselho/diretoria)');
const leadMemberId = uuid();
const leadMember = await req('POST', '/api/members', { id: leadMemberId, name: 'Teste Diretoria', cargo: 'DIRETORIA', funcao: 'FINANCEIRO', patch: 'FULL PATCH' }, admin);
ok(leadMember.status === 201, 'create leadership member', leadMember);
const leadUserId = uuid();
const leadUser = await req('POST', '/api/users', { id: leadUserId, name: 'Teste Diretoria', member_id: leadMemberId }, admin);
const lead = jar();
const leadAccept = await req('POST', '/api/auth/accept-invite', { token: leadUser.data.invite_token, email: 'diretoria@carniceiros.mc', password: 'SenhaDir123' }, lead);
ok(leadAccept.status === 200, 'leadership member first access', leadAccept);
const leadMe = await req('GET', '/api/me', undefined, lead);
ok(leadMe.status === 200 && leadMe.data.level === 'membro' && leadMe.data.can_agenda === true, 'leadership /api/me can_agenda=true (still membro)', leadMe);
const leadEvId = uuid();
const leadEv = await req('POST', '/api/events', { id: leadEvId, title: 'Evento da Diretoria', kind: 'Festa', event_date: '2026-12-30' }, lead);
ok(leadEv.status === 201, 'leadership creates agenda event 201', leadEv);
const leadFlyer = await req('POST', '/api/flyers', undefined, lead);
ok(leadFlyer.status === 201 && leadFlyer.data.id, 'leadership flyer intent 201', leadFlyer);
const leadPatch = await req('PATCH', '/api/events/' + leadEvId, { title: 'Editado' }, lead);
ok(leadPatch.status === 403, 'leadership cannot edit event (admin only) 403', leadPatch);
const leadDelete = await req('DELETE', '/api/events/' + leadEvId, undefined, lead);
ok(leadDelete.status === 403, 'leadership cannot delete event 403', leadDelete);
const leadWhats = await req('POST', '/api/whatsapp/agenda', {}, lead);
ok(leadWhats.status === 403, 'leadership cannot send agenda whatsapp 403', leadWhats);
const leadRsvpPut = await req('PUT', '/api/events/' + leadEvId + '/rsvp', { member_id: leadMemberId, status: 'confirmado' }, lead);
ok(leadRsvpPut.status === 403, 'leadership cannot admin-set RSVP 403', leadRsvpPut);
const leadMemberWrite = await req('POST', '/api/members', { id: uuid(), name: 'Proibido', patch: 'FULL PATCH' }, lead);
ok(leadMemberWrite.status === 403, 'leadership cannot create member 403', leadMemberWrite);
const leadUsers = await req('GET', '/api/users', undefined, lead);
ok(leadUsers.status === 403, 'leadership cannot list users 403', leadUsers);
const adminMeAgenda = await req('GET', '/api/me', undefined, admin);
ok(adminMeAgenda.data.can_agenda === true, 'admin can_agenda=true', adminMeAgenda);
// cargo avaliado ao vivo: mudar o cargo do membro vinculado muda a permissão na hora
await req('PATCH', '/api/members/' + leadMemberId, { cargo: 'GERAL' }, admin);
const downgraded = await req('POST', '/api/events', { id: uuid(), title: 'Proibido', kind: 'Festa', event_date: '2026-12-30' }, lead);
ok(downgraded.status === 403, 'GERAL cargo cannot add event 403', downgraded);
const downgradedMe = await req('GET', '/api/me', undefined, lead);
ok(downgradedMe.data.can_agenda === false, 'can_agenda=false after downgrade to GERAL', downgradedMe);
for (const [dados, allowed] of [
  [{ cargo: 'CONSELHO', funcao: 'ESTOQUE' }, true], [{ cargo: 'DIRETORIA', funcao: 'VICE PRESIDENTE' }, true],
  [{ cargo: 'CONSELHO', funcao: 'SECRETARIO' }, true], [{ cargo: 'DIRETORIA', funcao: 'PRESIDENTE' }, true],
  [{ cargo: 'GERAL', funcao: 'MENSALIDADE', patch: 'FULL PATCH' }, false], [{ cargo: 'GERAL', funcao: null, patch: 'HALF PATCH' }, false],
  [{ cargo: 'GERAL', funcao: null, patch: 'PROSPECT' }, false],
]) {
  await req('PATCH', '/api/members/' + leadMemberId, dados, admin);
  const m = await req('GET', '/api/me', undefined, lead);
  ok(m.data.can_agenda === allowed, `can_agenda=${allowed} for ${JSON.stringify(dados)}`, m.data);
}

sec('presença real: trava de 1h, justificativa do membro e conferência (função CHAMADA)');
await fetch(BASE + '/__local/control', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'reset-limiter' }) });
// Datas relativas ao agora: o teste não apodrece quando o calendário anda. O clube guarda hora literal de Curitiba (UTC-3).
const clubWall = offsetMs => { const d = new Date(Date.now() + offsetMs - 3 * 3600_000); return { event_date: d.toISOString().slice(0, 10), start_time: d.toISOString().slice(11, 16) }; };
const lockEvId = uuid(), soonEvId = uuid(), pastEvId = uuid();
const lockEv = await req('POST', '/api/events', { id: lockEvId, title: 'Evento distante', kind: 'Festa', ...clubWall(3 * 86400_000) }, admin);
const soonEv = await req('POST', '/api/events', { id: soonEvId, title: 'Evento em 30 minutos', kind: 'Festa', ...clubWall(30 * 60_000) }, admin);
const pastEv = await req('POST', '/api/events', { id: pastEvId, title: 'Evento já ocorrido', kind: 'Festa', ...clubWall(-2 * 86400_000) }, admin);
ok(lockEv.status === 201 && soonEv.status === 201 && pastEv.status === 201, 'cria eventos futuro / travado / passado', { futuro: lockEv.status, travado: soonEv.status, passado: pastEv.status });
const realMemberId = uuid();
const realMemberRow = await req('POST', '/api/members', { id: realMemberId, name: 'Teste Presença', cargo: 'GERAL', funcao: null, patch: 'FULL PATCH' }, admin);
ok(realMemberRow.status === 201, 'cria membro comum para a presença real', realMemberRow);
const realUserId = uuid();
const realUser = await req('POST', '/api/users', { id: realUserId, name: 'Teste Presença', member_id: realMemberId }, admin);
const real = jar();
const realAccept = await req('POST', '/api/auth/accept-invite', { token: realUser.data.invite_token, email: 'presenca@carniceiros.mc', password: 'SenhaReal123' }, real);
ok(realAccept.status === 200, 'membro comum primeiro acesso', realAccept);
const chamadaMemberId = uuid();
const chamadaMemberRow = await req('POST', '/api/members', { id: chamadaMemberId, name: 'Teste Chamada', cargo: 'GERAL', funcao: 'CHAMADA', patch: 'FULL PATCH' }, admin);
ok(chamadaMemberRow.status === 201, 'cria membro com a função CHAMADA', chamadaMemberRow);
const chamadaUserId = uuid();
const chamadaUser = await req('POST', '/api/users', { id: chamadaUserId, name: 'Teste Chamada', member_id: chamadaMemberId }, admin);
const chamada = jar();
const chamadaAccept = await req('POST', '/api/auth/accept-invite', { token: chamadaUser.data.invite_token, email: 'chamada@carniceiros.mc', password: 'SenhaChamada123' }, chamada);
ok(chamadaAccept.status === 200, 'membro CHAMADA primeiro acesso', chamadaAccept);
const realMe = await req('GET', '/api/me', undefined, real);
ok(realMe.data.can_chamada === false, 'membro GERAL sem função não confere presença', realMe.data);
const chamadaMe = await req('GET', '/api/me', undefined, chamada);
ok(chamadaMe.data.can_chamada === true, 'função CHAMADA libera a conferência', chamadaMe.data);
const adminChamadaMe = await req('GET', '/api/me', undefined, admin);
ok(adminChamadaMe.data.can_chamada === true, 'admin confere presença', adminChamadaMe.data);
await req('PATCH', '/api/members/' + leadMemberId, { cargo: 'DIRETORIA', funcao: null }, admin);
const leadChamadaMe = await req('GET', '/api/me', undefined, lead);
ok(leadChamadaMe.data.can_chamada === true, 'diretoria confere presença', leadChamadaMe.data);

const futConfirm = await req('POST', '/api/events/' + lockEvId + '/rsvp', { status: 'confirmado' }, real);
ok(futConfirm.status === 200 && futConfirm.data.presenca_real === null && futConfirm.data.justificativa === null, 'evento futuro: confirma sem presença real', futConfirm);
const futAusente = await req('POST', '/api/events/' + lockEvId + '/rsvp', { status: 'ausente', justificativa: 'Viagem de trabalho.' }, real);
ok(futAusente.status === 200 && futAusente.data.justificativa === 'Viagem de trabalho.' && futAusente.data.justificativa_tardia === false, 'evento futuro: ausência com motivo', futAusente);
const futSemMotivo = await req('POST', '/api/events/' + lockEvId + '/rsvp', { status: 'ausente' }, real);
ok(futSemMotivo.status === 200 && futSemMotivo.data.justificativa === null, 'no evento o motivo é opcional', futSemMotivo);
const futVolta = await req('POST', '/api/events/' + lockEvId + '/rsvp', { status: 'confirmado', justificativa: 'não deve ficar' }, real);
ok(futVolta.status === 200 && futVolta.data.justificativa === null && futVolta.data.justificativa_tardia === false, 'confirmar de novo apaga o motivo da falta', futVolta);
const futJust = await req('POST', '/api/events/' + lockEvId + '/rsvp/justificativa', { justificativa: 'Aviso antecipado.' }, real);
ok(futJust.status === 200 && futJust.data.justificativa === 'Aviso antecipado.' && futJust.data.justificativa_tardia === false, 'justificativa antes do prazo não é tardia', futJust);
const justVazia = await req('POST', '/api/events/' + lockEvId + '/rsvp/justificativa', { justificativa: '   ' }, real);
ok(justVazia.status === 400 && justVazia.data.error === 'justificativa_required', 'justificativa vazia dá 400', justVazia);
const justSemRegistro = await req('POST', '/api/events/' + soonEvId + '/rsvp/justificativa', { justificativa: 'Sem RSVP.' }, real);
ok(justSemRegistro.status === 404 && justSemRegistro.data.error === 'rsvp_not_found', 'justificar sem registro dá 404', justSemRegistro);
const justSemVinculo = await req('POST', '/api/events/' + lockEvId + '/rsvp/justificativa', { justificativa: 'Sem vínculo.' }, admin);
ok(justSemVinculo.status === 403 && justSemVinculo.data.error === 'no_member_link', 'conta sem membro vinculado não justifica', justSemVinculo);
const justLonga = await req('POST', '/api/events/' + lockEvId + '/rsvp/justificativa', { justificativa: 'x'.repeat(400) }, real);
ok(justLonga.status === 200 && justLonga.data.justificativa.length === 280, 'justificativa corta em 280 caracteres', justLonga.data?.justificativa?.length);

const soonSelf = await req('POST', '/api/events/' + soonEvId + '/rsvp', { status: 'confirmado' }, real);
ok(soonSelf.status === 409 && soonSelf.data.error === 'rsvp_locked', 'aviso a menos de 1h do evento dá 409', soonSelf);
const soonAdmin = await req('PUT', '/api/events/' + soonEvId + '/rsvp', { member_id: realMemberId, status: 'confirmado' }, admin);
ok(soonAdmin.status === 200 && soonAdmin.data.status === 'confirmado', 'liderança marca presença mesmo com o aviso travado', soonAdmin);
const soonJust = await req('POST', '/api/events/' + soonEvId + '/rsvp/justificativa', { justificativa: 'Imprevisto em cima da hora.' }, real);
ok(soonJust.status === 200 && soonJust.data.justificativa_tardia === true, 'justificativa dentro de 1h fica marcada como tardia', soonJust);
const soonConfer = await req('POST', '/api/events/' + soonEvId + '/rsvp/conferir', { member_id: realMemberId, presenca_real: 'foi' }, admin);
ok(soonConfer.status === 409 && soonConfer.data.error === 'event_not_started', 'conferência antes de o evento começar dá 409', soonConfer);

const pastSelf = await req('POST', '/api/events/' + pastEvId + '/rsvp', { status: 'confirmado' }, real);
ok(pastSelf.status === 409 && pastSelf.data.error === 'rsvp_locked', 'evento passado também trava o aviso do membro', pastSelf);
const conferGeral = await req('POST', '/api/events/' + pastEvId + '/rsvp/conferir', { member_id: realMemberId, presenca_real: 'foi' }, real);
ok(conferGeral.status === 403, 'membro GERAL não confere presença', conferGeral);
const conferChamada = await req('POST', '/api/events/' + pastEvId + '/rsvp/conferir', { member_id: realMemberId, presenca_real: 'foi' }, chamada);
ok(conferChamada.status === 201 && conferChamada.data.status === 'confirmado' && conferChamada.data.presenca_real === 'foi', 'função CHAMADA registra quem foi sem aviso prévio', conferChamada);
const conferFalta = await req('POST', '/api/events/' + pastEvId + '/rsvp/conferir', { member_id: realMemberId, presenca_real: 'nao_foi' }, chamada);
ok(conferFalta.status === 200 && conferFalta.data.status === 'confirmado' && conferFalta.data.presenca_real === 'nao_foi', 'confirmou e não foi fica registrado', conferFalta);
const pastJust = await req('POST', '/api/events/' + pastEvId + '/rsvp/justificativa', { justificativa: 'Pneu furado na estrada.' }, real);
ok(pastJust.status === 200 && pastJust.data.justificativa_tardia === true && pastJust.data.presenca_real === 'nao_foi', 'membro justifica a falta depois do evento', pastJust);
const rsvpAdminList = await req('GET', '/api/rsvp', undefined, admin);
const pastRow = rsvpAdminList.data.find(r => r.event_id === pastEvId && r.member_id === realMemberId);
ok(pastRow && pastRow.justificativa === 'Pneu furado na estrada.' && pastRow.presenca_real === 'nao_foi' && pastRow.justificativa_tardia === true, 'lista de RSVP traz motivo, presença real e tardia', pastRow);
const conferDiretoria = await req('POST', '/api/events/' + pastEvId + '/rsvp/conferir', { member_id: otherMember.id, presenca_real: 'foi' }, lead);
ok(conferDiretoria.status === 201 && conferDiretoria.data.presenca_real === 'foi', 'diretoria confere presença', conferDiretoria);
const conferLimpar = await req('POST', '/api/events/' + pastEvId + '/rsvp/conferir', { member_id: otherMember.id, presenca_real: 'limpar' }, admin);
ok(conferLimpar.status === 200 && conferLimpar.data.presenca_real === null, 'limpar desfaz a conferência', conferLimpar);
const limparSemRegistro = await req('POST', '/api/events/' + pastEvId + '/rsvp/conferir', { member_id: chamadaMemberId, presenca_real: 'limpar' }, admin);
ok(limparSemRegistro.status === 404 && limparSemRegistro.data.error === 'rsvp_not_found', 'limpar sem registro dá 404', limparSemRegistro);
const conferInvalido = await req('POST', '/api/events/' + pastEvId + '/rsvp/conferir', { member_id: realMemberId, presenca_real: 'talvez' }, admin);
ok(conferInvalido.status === 400 && conferInvalido.data.error === 'invalid_input', 'presença real inválida dá 400', conferInvalido);
const conferSemMembro = await req('POST', '/api/events/' + pastEvId + '/rsvp/conferir', { presenca_real: 'foi' }, admin);
ok(conferSemMembro.status === 400, 'conferência sem member_id dá 400', conferSemMembro);
const adminPutPreserva = await req('PUT', '/api/events/' + pastEvId + '/rsvp', { member_id: realMemberId, status: 'confirmado' }, admin);
ok(adminPutPreserva.status === 200 && adminPutPreserva.data.justificativa === 'Pneu furado na estrada.', 'ajuste da liderança preserva o motivo do membro', adminPutPreserva);
const waGeral = await req('POST', '/api/events/' + pastEvId + '/whatsapp', {}, real);
ok(waGeral.status === 403, 'membro GERAL não envia o evento ao grupo', waGeral);
const waCedo = await req('POST', '/api/events/' + soonEvId + '/whatsapp', {}, admin);
ok(waCedo.status === 409 && waCedo.data.error === 'event_not_started', 'envio do resumo antes do evento dá 409', waCedo);
const waSemEvento = await req('POST', '/api/events/' + uuid() + '/whatsapp', {}, admin);
ok(waSemEvento.status === 404, 'envio de evento inexistente dá 404', waSemEvento);
const waChamada = await req('POST', '/api/events/' + pastEvId + '/whatsapp', {}, chamada);
ok(waChamada.status === 502 && ['whatsapp_not_configured', 'whatsapp_unavailable'].includes(waChamada.data.error), 'função CHAMADA chega no envio e ele cai seguro sem a chave do WhatsApp', waChamada);
const waAdmin = await req('POST', '/api/events/' + pastEvId + '/whatsapp', {}, admin);
ok(waAdmin.status === 502 && ['whatsapp_not_configured', 'whatsapp_unavailable'].includes(waAdmin.data.error), 'admin envia o resumo do evento conferido', waAdmin);
await req('PATCH', '/api/members/' + chamadaMemberId, { funcao: null }, admin);
const revogadoMe = await req('GET', '/api/me', undefined, chamada);
const revogado = await req('POST', '/api/events/' + pastEvId + '/rsvp/conferir', { member_id: realMemberId, presenca_real: 'foi' }, chamada);
ok(revogadoMe.data.can_chamada === false && revogado.status === 403, 'função CHAMADA revogada perde a conferência na hora', { can_chamada: revogadoMe.data.can_chamada, status: revogado.status });
const waRevogada = await req('POST', '/api/events/' + pastEvId + '/whatsapp', {}, chamada);
ok(waRevogada.status === 403, 'função CHAMADA revogada também perde o envio ao grupo', waRevogada);
await req('PATCH', '/api/members/' + leadMemberId, { cargo: 'GERAL', funcao: null, patch: 'PROSPECT' }, admin);

sec('flyer permission: plain member adds flyer + flyer-sourced event, no delete/manual');
// libera o bucket 'invite' compartilhado (limite por IP) para não deslocar o teste de rate-limit adiante
await fetch(BASE + '/__local/control', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'reset-limiter' }) });
const flyMemberId = uuid();
const flyMemberRow = await req('POST', '/api/members', { id: flyMemberId, name: 'Teste Panfleto', patch: 'FULL PATCH' }, admin);
ok(flyMemberRow.status === 201, 'create plain member for flyer flow', flyMemberRow);
const flyUserId = uuid();
const flyUser = await req('POST', '/api/users', { id: flyUserId, name: 'Teste Panfleto', member_id: flyMemberId }, admin);
const flyerMe2 = jar();
const flyAccept = await req('POST', '/api/auth/accept-invite', { token: flyUser.data.invite_token, email: 'panfleto@carniceiros.mc', password: 'SenhaPan123' }, flyerMe2);
ok(flyAccept.status === 200, 'plain member first access', flyAccept);
const flyMe = await req('GET', '/api/me', undefined, flyerMe2);
ok(flyMe.status === 200 && flyMe.data.level === 'membro' && flyMe.data.can_agenda === false, 'plain member can_agenda=false', flyMe.data);
const flyManual = await req('POST', '/api/events', { id: uuid(), title: 'Manual Proibido', kind: 'Festa', event_date: '2027-01-05' }, flyerMe2);
ok(flyManual.status === 403, 'plain member cannot create manual event 403', flyManual);
const fIntent = await req('POST', '/api/flyers', undefined, flyerMe2);
ok(fIntent.status === 201 && fIntent.data.id && fIntent.data.signedUrl, 'plain member flyer intent + signedUrl', fIntent.data);
const fId = fIntent.data.id;
const fUp = await fetch(BASE + fIntent.data.signedUrl, { method: 'PUT', headers: { 'content-type': 'image/jpeg' }, body: JPEG });
ok(fUp.status === 200, 'plain member uploads flyer bytes', { status: fUp.status });
const fComplete = await req('POST', '/api/flyers/' + fId + '/complete', undefined, flyerMe2);
ok(fComplete.status === 200 && fComplete.data.status === 'ready', 'plain member complete -> ready', fComplete);
let fParse = await req('POST', '/api/flyers/' + fId + '/parse', undefined, flyerMe2);
if (fParse.status === 202) fParse = await req('POST', '/api/flyers/' + fId + '/parse', undefined, flyerMe2);
const fEx = fParse.data.extraction;
ok(fParse.data.status === 'parsed' && fEx?.title && fEx?.event_date, 'plain member parses flyer', fParse.data);
const fEv = await req('POST', '/api/events', { id: uuid(), title: fEx.title, kind: fEx.kind || 'Festa', location: fEx.location, event_date: fEx.event_date, start_time: fEx.start_time, source: 'ia', flyer_id: fId }, flyerMe2);
ok(fEv.status === 201 && fEv.data.source === 'ia' && fEv.data.flyer_id === fId, 'plain member creates flyer-sourced event 201', fEv.data);
const fEvPatch = await req('PATCH', '/api/events/' + fEv.data.id, { title: 'X' }, flyerMe2);
ok(fEvPatch.status === 403, 'plain member cannot edit event 403', fEvPatch);
const fEvDel = await req('DELETE', '/api/events/' + fEv.data.id, undefined, flyerMe2);
ok(fEvDel.status === 403, 'plain member cannot delete event 403', fEvDel);
const fFlyDel = await req('DELETE', '/api/flyers/' + fId, undefined, flyerMe2);
ok(fFlyDel.status === 403, 'plain member cannot delete own flyer 403', fFlyDel);
const fFake = await req('POST', '/api/events', { id: uuid(), title: 'Panfleto Fantasma', kind: 'Festa', event_date: '2027-01-06', source: 'ia', flyer_id: uuid() }, flyerMe2);
ok(fFake.status === 404, 'plain member cannot attach nonexistent flyer 404', fFake);
await req('DELETE', '/api/events/' + fEv.data.id, undefined, admin);
await req('DELETE', '/api/flyers/' + fId, undefined, admin);
await req('DELETE', '/api/users/' + flyUserId, undefined, admin);
await req('DELETE', '/api/members/' + flyMemberId, undefined, admin);

sec('agenda email: member email field + notify on new event');
const emails = async () => (await (await fetch(BASE + '/__local/emails')).json()).emails;
const ctl = (action, dados) => fetch(BASE + '/__local/control', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action, ...dados }) });
await ctl('clear-emails');
const emAId = uuid(), emBId = uuid(), emOffId = uuid(), emNoneId = uuid();
const emBad = await req('POST', '/api/members', { id: emAId, name: 'Email A', patch: 'FULL PATCH', email: 'nao-e-email' }, admin);
ok(emBad.status === 400 && emBad.data.error === 'invalid_email', 'member invalid email 400', emBad);
const emA = await req('POST', '/api/members', { id: emAId, name: 'Email A', patch: 'FULL PATCH', email: 'A@Email.com' }, admin);
ok(emA.status === 201 && emA.data.email === 'a@email.com', 'member email lowercased on create', emA);
const emB = await req('POST', '/api/members', { id: emBId, name: 'Email B', patch: 'FULL PATCH', email: 'b@email.com' }, admin);
ok(emB.status === 201 && emB.data.email === 'b@email.com', 'second member email', emB);
const emOff = await req('POST', '/api/members', { id: emOffId, name: 'Email Inativo', patch: 'FULL PATCH', email: 'inativo@email.com', active: false }, admin);
ok(emOff.status === 201 && emOff.data.active === false, 'inactive member with email', emOff);
const emNone = await req('POST', '/api/members', { id: emNoneId, name: 'Sem Email', patch: 'FULL PATCH' }, admin);
ok(emNone.status === 201 && emNone.data.email === null, 'active member without email', emNone);
const emPatch = await req('PATCH', '/api/members/' + emBId, { email: 'b2@email.com' }, admin);
ok(emPatch.status === 200 && emPatch.data.email === 'b2@email.com', 'member email patch', emPatch);
const emNull = await req('PATCH', '/api/members/' + emNoneId, { email: null }, admin);
ok(emNull.status === 200 && emNull.data.email === null, 'member email null patch ok', emNull);
const emEvId = uuid();
const emEv = await req('POST', '/api/events', { id: emEvId, title: 'Festa do E-mail', kind: 'Festa', location: 'Sede', event_date: '2026-12-25', start_time: '21:00', end_time: '02:00', description: 'Celebração de teste.' }, admin);
ok(emEv.status === 201, 'manual event created (email trigger)', emEv);
const sent = await emails();
const tos = sent.flatMap(m => m.to).sort();
ok(sent.length === 2 && tos.join(',') === 'a@email.com,b2@email.com', 'email sent only to active members with email', sent.map(m => m.to));
ok(sent.every(m => m.subject.includes('Festa do E-mail')), 'email subject has event title', sent.map(m => m.subject));
ok(sent.every(m => m.text.includes('25/12/2026') && m.html.includes('Sede')), 'email body has date/location', sent[0]?.text);
await ctl('clear-emails');
const emEvAgain = await req('POST', '/api/events', { id: emEvId, title: 'Festa do E-mail', kind: 'Festa', event_date: '2026-12-25' }, admin);
ok(emEvAgain.status === 200, 'idempotent event re-create 200', emEvAgain);
ok((await emails()).length === 0, 'no email on idempotent re-create', await emails());
await ctl('clear-emails'); await ctl('email-fail');
const emEvFail = await req('POST', '/api/events', { id: uuid(), title: 'Evento Falha E-mail', kind: 'Festa', event_date: '2026-12-26' }, admin);
ok(emEvFail.status === 201, 'event created even when email fails (best-effort)', emEvFail);
ok((await emails()).length === 0, 'failed email captured nothing', await emails());
await req('DELETE', '/api/events/' + emEvFail.data.id, undefined, admin);
await ctl('clear-emails'); await ctl('email-off');
const emEvOff = await req('POST', '/api/events', { id: uuid(), title: 'Evento Sem Config', kind: 'Festa', event_date: '2026-12-27' }, admin);
ok(emEvOff.status === 201, 'event created when email unconfigured', emEvOff);
ok((await emails()).length === 0, 'no email when unconfigured (opt-in)', await emails());
await ctl('email-on');
await req('DELETE', '/api/events/' + emEvOff.data.id, undefined, admin);
await ctl('clear-emails');
const emIaEv = await req('POST', '/api/events', { id: uuid(), title: 'Evento IA E-mail', kind: 'Festa', event_date: '2026-12-29', source: 'ia', flyer_id: uuid() }, admin);
ok(emIaEv.status === 201, 'ia event created', emIaEv);
ok((await emails()).length === 2, 'ia event also emails members', await emails());
await req('DELETE', '/api/events/' + emIaEv.data.id, undefined, admin);
await req('DELETE', '/api/events/' + emEvId, undefined, admin);
await req('DELETE', '/api/members/' + emAId, undefined, admin);
await req('DELETE', '/api/members/' + emBId, undefined, admin);
await req('DELETE', '/api/members/' + emOffId, undefined, admin);
await req('DELETE', '/api/members/' + emNoneId, undefined, admin);
await ctl('clear-emails');

sec('FIXADOS: só festa e data fixada disparam o aviso automático');
const fxMemId = uuid();
await req('POST', '/api/members', { id: fxMemId, name: 'Fixados Teste', patch: 'FULL PATCH', email: 'fixados@email.com' }, admin);
await ctl('clear-emails');
const fxPasseioId = uuid();
const fxPasseio = await req('POST', '/api/events', { id: fxPasseioId, title: 'Passeio Solto', kind: 'Passeio', event_date: '2027-03-04' }, admin);
ok(fxPasseio.status === 201, 'fixados: passeio criado', fxPasseio);
ok((await emails()).length === 0, 'passeio sem fixar não avisa', await emails());
ok(fxPasseio.data.fixado === false, 'fixado=false vindo do create', fxPasseio.data);
await ctl('clear-emails');
const fxFlip = await req('PATCH', '/api/events/' + fxPasseioId, { fixado: true }, admin);
ok(fxFlip.status === 200 && fxFlip.data.fixado === true, 'patch fixa a data', fxFlip.data);
const fxFlipMail = await emails();
ok(fxFlipMail.length === 1 && fxFlipMail[0].subject.includes('Data fixada na agenda') && fxFlipMail[0].subject.includes('Passeio Solto'), 'virar fixado avisa uma vez', fxFlipMail.map(m => m.subject));
await ctl('clear-emails');
const fxEditAgain = await req('PATCH', '/api/events/' + fxPasseioId, { title: 'Passeio Solto II' }, admin);
ok(fxEditAgain.status === 200 && (await emails()).length === 0, 'editar evento já fixado não reavisa', await emails());
await ctl('clear-emails');
const fxNew = await req('POST', '/api/events', { id: uuid(), title: 'Encontro Fixado', kind: 'Evento externo', event_date: '2027-03-05', fixado: true }, admin);
ok(fxNew.status === 201 && fxNew.data.fixado === true, 'criar já fixado', fxNew.data);
ok((await emails()).length === 1, 'evento fixado criado avisa', await emails());
await ctl('clear-emails');
const fxFesta = await req('POST', '/api/events', { id: uuid(), title: 'Festa Automática', kind: 'Festa', event_date: '2027-03-06' }, admin);
ok(fxFesta.status === 201 && fxFesta.data.fixado === false, 'festa sem fixar', fxFesta.data);
ok((await emails()).length === 1, 'festa sempre avisa', await emails());
await ctl('clear-emails');
const fxUnset = await req('PATCH', '/api/events/' + fxPasseioId, { fixado: false }, admin);
ok(fxUnset.status === 200 && fxUnset.data.fixado === false && (await emails()).length === 0, 'desfixar não avisa', await emails());
const fxList = await req('GET', '/api/events?from=2027-03-01&to=2027-03-31', undefined, admin);
const fxRows = Array.isArray(fxList.data) ? fxList.data : [];
ok(fxList.status === 200 && fxRows.length === 3 && fxRows.every(e => 'fixado' in e), 'lista traz fixado', fxRows.map(e => [e.title, e.fixado]));
await req('DELETE', '/api/events/' + fxPasseioId, undefined, admin);
await req('DELETE', '/api/events/' + fxNew.data.id, undefined, admin);
await req('DELETE', '/api/events/' + fxFesta.data.id, undefined, admin);
await req('DELETE', '/api/members/' + fxMemId, undefined, admin);
await ctl('clear-emails');

sec('agenda email button: POST /api/email/agenda (manual list to members)');
await ctl('clear-emails');
const agAId = uuid(), agBId = uuid(), agNoEmailId = uuid();
await req('POST', '/api/members', { id: agAId, name: 'Agenda A', patch: 'FULL PATCH', email: 'agendaa@email.com' }, admin);
await req('POST', '/api/members', { id: agBId, name: 'Agenda B', patch: 'FULL PATCH', email: 'agendab@email.com' }, admin);
await req('POST', '/api/members', { id: agNoEmailId, name: 'Agenda Sem Email', patch: 'FULL PATCH' }, admin);
const agDate = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);
const agEvId = uuid();
const agEv = await req('POST', '/api/events', { id: agEvId, title: 'Passeio da Agenda', kind: 'Passeio', location: 'Serra', meetup_location: 'Sede do Clube', meetup_time: '07:15', event_date: agDate, start_time: '08:00' }, admin);
ok(agEv.status === 201, 'agenda event created', agEv);
await ctl('clear-emails');
const agSend = await req('POST', '/api/email/agenda', {}, admin);
ok(agSend.status === 200 && agSend.data.ok === true && agSend.data.recipients === 2, 'admin email agenda sends to 2 members', agSend);
ok(agSend.data.count >= 1, 'agenda count includes upcoming events', agSend.data);
const agSent = await emails();
ok(agSent.length === 2 && agSent.flatMap(m => m.to).sort().join(',') === 'agendaa@email.com,agendab@email.com', 'agenda email only active members with email', agSent.map(m => m.to));
ok(agSent.every(m => m.subject.includes('Agenda Carniceiros MC')), 'agenda email subject', agSent.map(m => m.subject));
ok(agSent.every(m => m.text.includes('Passeio da Agenda') && m.html.includes('Serra')), 'agenda email body lists the event', agSent[0]?.text);
ok(agSent.every(m => m.text.includes('Reunião Ordinária de Novembro')), 'agenda email includes the scheduled meeting', agSent[0]?.text);
ok(agSent.every(m => m.text.includes('🚏 Encontro: 07:15 · Sede do Clube')), 'agenda email leva o encontro do evento', agSent[0]?.text);
const agReadMember = uuid(), agReadUser = uuid();
await req('POST', '/api/members', { id: agReadMember, name: 'Leitor Agenda', patch: 'FULL PATCH' }, admin);
const agReadCreated = await req('POST', '/api/users', { id: agReadUser, name: 'Leitor Agenda', member_id: agReadMember }, admin);
const agReadJar = jar();
await req('POST', '/api/auth/accept-invite', { token: agReadCreated.data.invite_token, email: 'leitoragenda@email.com', password: 'SenhaForte123' }, agReadJar);
const agForbidden = await req('POST', '/api/email/agenda', {}, agReadJar);
ok(agForbidden.status === 403 && agForbidden.data.error === 'forbidden', 'non-admin email agenda 403', agForbidden);
await ctl('clear-emails'); await ctl('email-off');
const agOff = await req('POST', '/api/email/agenda', {}, admin);
ok(agOff.status === 502 && agOff.data.error === 'email_not_configured', 'email agenda unconfigured 502', agOff);
await ctl('email-on');
await ctl('clear-emails'); await ctl('email-fail');
const agFail = await req('POST', '/api/email/agenda', {}, admin);
ok(agFail.status === 502 && agFail.data.error === 'email_unavailable', 'email agenda send failure 502', agFail);
await ctl('clear-emails');
await req('DELETE', '/api/members/' + agAId, undefined, admin);
await req('DELETE', '/api/members/' + agBId, undefined, admin);
const agNone = await req('POST', '/api/email/agenda', {}, admin);
ok(agNone.status === 400 && agNone.data.error === 'no_recipients', 'email agenda no recipients 400', agNone);
await req('DELETE', '/api/events/' + agEvId, undefined, admin);
await req('DELETE', '/api/users/' + agReadUser, undefined, admin);
await req('DELETE', '/api/members/' + agReadMember, undefined, admin);
await req('DELETE', '/api/members/' + agNoEmailId, undefined, admin);
await ctl('clear-emails');

sec('prova de envio: POST /api/email/teste cai só na caixa de quem pediu');
const tMemId = uuid(), tUsrId = uuid();
await req('POST', '/api/members', { id: tMemId, name: 'Teste Email Self', patch: 'FULL PATCH', email: 'selfteste@email.com' }, admin);
const tUsr = await req('POST', '/api/users', { id: tUsrId, name: 'Teste Email Self', member_id: tMemId }, admin);
const tJar = jar();
await req('POST', '/api/auth/accept-invite', { token: tUsr.data.invite_token, email: 'selfteste@email.com', password: 'SenhaForte123' }, tJar);
const tForbidden = await req('POST', '/api/email/teste', {}, tJar);
ok(tForbidden.status === 403 && tForbidden.data.error === 'forbidden', 'non-admin email teste 403', tForbidden);
const tEvId = uuid();
const tEv = await req('POST', '/api/events', { id: tEvId, title: 'Roger do Teste', kind: 'Passeio', location: 'Garagem', event_date: new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10), start_time: '10:00' }, admin);
ok(tEv.status === 201, 'evento de teste criado', tEv.status);
await ctl('clear-emails');
const tSend = await req('POST', '/api/email/teste', {}, admin);
ok(tSend.status === 200 && tSend.data.ok === true && tSend.data.count >= 1, 'admin email teste 200', tSend);
const tMail = await emails();
ok(tMail.length === 1 && tMail[0].to.join(',') === BOB.email, 'teste manda só para a própria conta', tMail.map(m => m.to));
ok(tMail[0].subject.startsWith('[teste]'), 'assunto marcado como teste', tMail[0]?.subject);
ok(tMail[0].text.includes('Roger do Teste') && tMail[0].html.includes('Garagem'), 'corpo traz a agenda', tMail[0]?.text);
await ctl('clear-emails'); await ctl('email-off');
const tOff = await req('POST', '/api/email/teste', {}, admin);
ok(tOff.status === 502 && tOff.data.error === 'email_not_configured', 'email teste desconfigurado 502', tOff);
await ctl('email-on'); await ctl('clear-emails'); await ctl('email-fail');
const tFail = await req('POST', '/api/email/teste', {}, admin);
ok(tFail.status === 502 && tFail.data.error === 'email_unavailable', 'email teste com falha de envio 502', tFail);
const tTrail = await req('GET', '/api/admin/audit?limit=300', undefined, admin);
ok(tTrail.data.items.some(e => e.action === 'email_send' && e.entity === 'teste'), 'auditoria registra o teste', tTrail.data.items.slice(0, 8).map(e => e.action));
await req('DELETE', '/api/events/' + tEvId, undefined, admin);
await req('DELETE', '/api/users/' + tUsrId, undefined, admin);
await req('DELETE', '/api/members/' + tMemId, undefined, admin);
await ctl('clear-emails');

sec('mensalidade: todos leem, só o responsável pela mensalidade e o admin escrevem');
await ctl('reset-limiter');
const mesTeste = '2026-11';
const ledger0 = await req('GET', '/api/mensalidade', undefined, admin);
ok(ledger0.status === 200 && Array.isArray(ledger0.data) && ledger0.data.length > 0, 'admin reads the mensalidade ledger', ledger0.status);
const anonLedger = await req('GET', '/api/mensalidade');
ok(anonLedger.status === 401, 'anonymous cannot read mensalidade', anonLedger);
const plainMemberId = uuid(), plainUserId = uuid();
await req('POST', '/api/members', { id: plainMemberId, name: 'Teste Mensalidade Comum', patch: 'FULL PATCH' }, admin);
const plainCreated = await req('POST', '/api/users', { id: plainUserId, name: 'Teste Mensalidade Comum', member_id: plainMemberId }, admin);
const plainJar = jar();
const plainAccept = await req('POST', '/api/auth/accept-invite', { token: plainCreated.data.invite_token, email: 'comum@carniceiros.mc', password: 'SenhaComum123' }, plainJar);
ok(plainAccept.status === 200, 'plain member first access', plainAccept);
const plainMe = await req('GET', '/api/me', undefined, plainJar);
ok(plainMe.status === 200 && plainMe.data.can_mensalidade === false, 'plain member can_mensalidade=false', plainMe.data);
const plainRead = await req('GET', '/api/mensalidade', undefined, plainJar);
ok(plainRead.status === 200 && plainRead.data.length === ledger0.data.length, 'any member reads the same ledger', plainRead.status);
const plainWrite = await req('PUT', '/api/mensalidade', { member_id: plainMemberId, competencia: mesTeste, status: 'pago' }, plainJar);
ok(plainWrite.status === 403 && plainWrite.data.error === 'forbidden', 'plain member cannot write mensalidade', plainWrite);
const teseMemberId = uuid(), teseUserId = uuid();
await req('POST', '/api/members', { id: teseMemberId, name: 'Teste Tesouraria', patch: 'FULL PATCH', funcao: 'MENSALIDADE' }, admin);
const teseCreated = await req('POST', '/api/users', { id: teseUserId, name: 'Teste Tesouraria', member_id: teseMemberId }, admin);
const teseJar = jar();
await req('POST', '/api/auth/accept-invite', { token: teseCreated.data.invite_token, email: 'tesouraria@carniceiros.mc', password: 'SenhaTeso123' }, teseJar);
const teseMe = await req('GET', '/api/me', undefined, teseJar);
ok(teseMe.data.level === 'membro' && teseMe.data.can_mensalidade === true, 'MENSALIDADE cargo can_mensalidade=true', teseMe.data);
ok(teseMe.data.can_agenda === false, 'MENSALIDADE cargo gains no agenda rights', teseMe.data);
const pay = await req('PUT', '/api/mensalidade', { member_id: plainMemberId, competencia: mesTeste, status: 'pago' }, teseJar);
ok(pay.status === 201 && pay.data.status === 'pago' && pay.data.member_id === plainMemberId, 'responsável launches a payment', pay);
const resubmit = await req('PUT', '/api/mensalidade', { member_id: plainMemberId, competencia: mesTeste, status: 'atrasado', observacao: 'Avisou dia 12' }, teseJar);
ok(resubmit.status === 200 && resubmit.data.id === pay.data.id && resubmit.data.observacao === 'Avisou dia 12', 'same competence updates the single row', resubmit);
const readBack = await req('GET', '/api/mensalidade', undefined, plainJar);
const mine = readBack.data.filter(r => r.member_id === plainMemberId && r.competencia === mesTeste);
ok(mine.length === 1 && mine[0].status === 'atrasado', 'member reads back one updated row', mine);
const cleared = await req('PUT', '/api/mensalidade', { member_id: plainMemberId, competencia: mesTeste, status: 'pendente' }, admin);
ok(cleared.status === 200 && cleared.data.removed === true, 'pendente without note removes the row', cleared);
const afterClear = await req('GET', '/api/mensalidade', undefined, admin);
ok(!afterClear.data.some(r => r.member_id === plainMemberId && r.competencia === mesTeste), 'cleared competence falls back to pendente', afterClear.data.length);
const kept = await req('PUT', '/api/mensalidade', { member_id: plainMemberId, competencia: mesTeste, status: 'pendente', observacao: 'Acordo registrado' }, admin);
ok(kept.status === 201 && kept.data.status === 'pendente' && kept.data.observacao === 'Acordo registrado', 'pendente com observação mantém o lançamento', kept);
const isento = await req('PUT', '/api/mensalidade', { member_id: teseMemberId, competencia: '2026-10', status: 'isento', observacao: 'Colaborador da sede' }, admin);
ok(isento.status === 201 && isento.data.status === 'isento', 'admin launches mensalidade too', isento);
const badMonth = await req('PUT', '/api/mensalidade', { member_id: plainMemberId, competencia: '2026-13', status: 'pago' }, admin);
ok(badMonth.status === 400, 'invalid competence 400', badMonth);
const badStatus = await req('PUT', '/api/mensalidade', { member_id: plainMemberId, competencia: mesTeste, status: 'quitado' }, admin);
ok(badStatus.status === 400, 'invalid status 400', badStatus);
const badMember = await req('PUT', '/api/mensalidade', { member_id: uuid(), competencia: mesTeste, status: 'pago' }, admin);
ok(badMember.status === 404, 'unknown member 404', badMember);
const longNote = await req('PUT', '/api/mensalidade', { member_id: plainMemberId, competencia: mesTeste, status: 'pago', observacao: 'x'.repeat(301) }, admin);
ok(longNote.status === 400, 'oversized note 400', longNote);

sec('resumo do ano: conta da planilha, imagem PNG, envio ao grupo e valor por membro');
const { calcularResumo, brl: brlServidor, renderResumoPng, legendaResumo } = await import('../functions/mensalidadeResumo.mjs');
const mm = [{ id: 'a', name: 'ALFA', active: true }, { id: 'b', name: 'BRAVO', active: true, mensalidade_cents: 5000 }, { id: 'c', name: 'CHARLIE', active: false }, { id: 'd', name: 'DELTA', active: true }];
const ll = [];
for (let n = 1; n <= 11; n++) ll.push({ member_id: 'a', competencia: `2026-${String(n).padStart(2, '0')}`, status: 'pago' });
for (let n = 1; n <= 6; n++) ll.push({ member_id: 'b', competencia: `2026-${String(n).padStart(2, '0')}`, status: 'pago' });
ll.push({ member_id: 'c', competencia: '2026-01', status: 'pago' });
ll.push({ member_id: 'd', competencia: '2026-03', status: 'atrasado' });
const calc = calcularResumo(mm, ll, { ano: 2026, mes: 12, hoje: '2026-12-08' });
ok(calc.membros === 3 && calc.arrecadadoAnoCents === 129000 && calc.arrecadadoMesCents === 0, 'resumo soma os pagos do ano (11×90 + 6×50) e ignora inativo', calc);
ok(calc.atrasadoCents === 124000 && calc.aPagarCents === 23000 && calc.emAbertoCents === 147000 && calc.mesesAtrasados === 16, 'atrasados × valor = total (janeiro até novembro em atraso, dezembro a pagar)', calc);
ok(calc.devem.length === 3 && calc.devem[0].name === 'DELTA' && calc.devem[0].meses === 12 && calc.devem[1].totalCents === 30000 && calc.devem[2].name === 'ALFA' && calc.devem[2].meses === 1, 'devem lista os devedores do maior para o menor', calc.devem);
ok(brlServidor(129000) === 'R$ 1.290,00' && brlServidor(50) === 'R$ 0,50', 'valor em reais no formato do clube', brlServidor(129000));
const calcNov = calcularResumo(mm, ll, { ano: 2026, mes: 11, hoje: '2026-12-01' });
ok(calcNov.emDiaMes === 1 && calcNov.pagaram.length === 1 && calcNov.aPagarCents === 0 && calcNov.atrasadoCents === 124000, 'resumo do mês que fechou conta tudo como atraso', calcNov);
const legendaNormal = legendaResumo(calcNov), legendaParcial = legendaResumo(calcNov, { parcial: true });
ok(legendaNormal.startsWith('*Carniceiros MC · mensalidades*') && legendaNormal.includes('Resumo de Novembro de 2026: 1 de 3 membros em dia.') && !legendaNormal.includes('parcial'), 'legenda do resumo final não se anuncia parcial', legendaNormal);
ok(legendaParcial.includes('Resumo de Novembro de 2026 (parcial, batido em') && legendaParcial.includes('1 de 3 membros em dia.'), 'retrato da reunião marca que o mês ainda está aberto', legendaParcial);
const calcFuturo = calcularResumo(mm, ll, { ano: 2026, mes: 12, hoje: '2026-06-15' });
ok(calcFuturo.mesesConsiderados === 6 && calcFuturo.emAbertoCents === 54000 && calcFuturo.aPagarCents === 9000 && calcFuturo.atrasadoCents === 45000 && calcFuturo.devem.length === 1, 'meses que ainda não chegaram não entram na dívida', calcFuturo);
const llIsento = Array.from({ length: 12 }, (_, i) => ({ member_id: 'x', competencia: `2026-${String(i + 1).padStart(2, '0')}`, status: 'isento' }));
const calcIsento = calcularResumo([{ id: 'x', name: 'XIS', active: true }], llIsento, { ano: 2026, mes: 12, hoje: '2026-12-08' });
ok(calcIsento.emDiaMes === 1 && calcIsento.isentos.length === 1 && calcIsento.emAbertoCents === 0 && calcIsento.arrecadadoAnoCents === 0 && calcIsento.devem.length === 0, 'isento conta como em dia sem valor', calcIsento);
const pngUnit = await renderResumoPng(calc);
ok(pngUnit[0] === 0x89 && pngUnit[1] === 0x50 && pngUnit[2] === 0x4e && pngUnit[3] === 0x47 && pngUnit.length > 1000, 'imagem do resumo é um PNG', pngUnit.length);
ok(calc.devem.filter(d => d.fixo).map(d => d.name).join() === 'BRAVO' && calc.devem.filter(d => !d.fixo).length === 2, 'nômade (valor fixo) sai da lista do geral', calc.devem.map(d => [d.name, d.fixo]));
ok(calc.devem.find(d => d.fixo).valorCents === 5000 && calc.devem.find(d => !d.fixo).valorCents === 9000, 'cada devedor carrega o valor do mês dele', calc.devem.map(d => [d.name, d.valorCents]));
const calcDia = calcularResumo(mm, [...ll, { member_id: 'b', competencia: '2026-12', status: 'pago' }], { ano: 2026, mes: 12, hoje: '2026-12-08' });
ok(calcDia.pagaram.length === 1 && calcDia.pagaram[0].fixo === true, 'quem pagou com valor fixo é marcado como nômade', calcDia.pagaram);
const calcIsentoFixo = calcularResumo([{ id: 'x', name: 'XIS', active: true, mensalidade_cents: 3500 }], llIsento, { ano: 2026, mes: 12, hoje: '2026-12-08' });
ok(calcIsentoFixo.isentos[0].fixo === true && calcIsentoFixo.isentos[0].valorCents === 3500, 'isento com valor fixo também vai para o bloco dos nômades', calcIsentoFixo.isentos);

const anoResumo = mesTeste.slice(0, 4), mesResumo = Number(mesTeste.slice(5));
const resumoAnon = await req('GET', `/api/mensalidade/resumo?ano=${anoResumo}&mes=${mesResumo}`);
ok(resumoAnon.status === 401, 'anonymous cannot read the resumo', resumoAnon);
const resumoRuim = await req('GET', '/api/mensalidade/resumo?ano=2026&mes=13', undefined, admin);
ok(resumoRuim.status === 400, 'invalid month 400', resumoRuim);
const rotaResumo = await req('GET', `/api/mensalidade/resumo?ano=${anoResumo}&mes=${mesResumo}`, undefined, plainJar);
const membrosResumo = (await req('GET', '/api/members', undefined, admin)).data.filter(m => m.active);
const lancResumo = (await req('GET', '/api/mensalidade', undefined, admin)).data;
// O valor do clube em cada mês vem do histórico; sem reajuste, o ano inteiro é R$ 90.
const valoresResumo = (await req('GET', '/api/mensalidade/valores', undefined, admin)).data;
const esperado = calcularResumo(membrosResumo, lancResumo, { ano: Number(anoResumo), mes: mesResumo, valores: valoresResumo.valores });
ok(rotaResumo.status === 200 && JSON.stringify({ ...rotaResumo.data, enviado: undefined }) === JSON.stringify({ ...esperado, enviado: undefined }), 'any member reads the same resumo the ledger produces', { route: { emAberto: rotaResumo.data?.emAbertoCents, membros: rotaResumo.data?.membros }, esperado: { emAberto: esperado.emAbertoCents, membros: esperado.membros } });
const pngRes = await fetch(API + `/api/mensalidade/resumo.png?ano=${anoResumo}&mes=${mesResumo}`, { headers: { cookie: plainJar.header() } });
const pngBytes = new Uint8Array(await pngRes.arrayBuffer());
const pngLargura = ((pngBytes[16] << 24) | (pngBytes[17] << 16) | (pngBytes[18] << 8) | pngBytes[19]) >>> 0;
ok(pngRes.status === 200 && pngRes.headers.get('content-type') === 'image/png' && pngBytes[0] === 0x89 && pngLargura === 1080, 'image route serves a 1080px PNG', { status: pngRes.status, type: pngRes.headers.get('content-type'), pngLargura });
const enviarAnon = await req('POST', '/api/mensalidade/resumo/enviar', { competencia: mesTeste });
ok(enviarAnon.status === 401, 'anonymous cannot send the resumo', enviarAnon);
const enviarPlain = await req('POST', '/api/mensalidade/resumo/enviar', { competencia: mesTeste }, plainJar);
ok(enviarPlain.status === 403, 'plain member cannot send the resumo', enviarPlain);
const enviarRuim = await req('POST', '/api/mensalidade/resumo/enviar', { competencia: '2026-13' }, teseJar);
ok(enviarRuim.status === 400, 'invalid competence on send 400', enviarRuim);
const enviarFalha = await req('POST', '/api/mensalidade/resumo/enviar', { competencia: mesTeste }, teseJar);
ok(enviarFalha.status === 502 && ['whatsapp_not_configured', 'whatsapp_unavailable'].includes(enviarFalha.data.error), 'send without the WhatsApp key fails safe', enviarFalha);
const marcaAposFalha = await req('GET', `/api/mensalidade/resumo?ano=${anoResumo}&mes=${mesResumo}`, undefined, admin);
ok(marcaAposFalha.data.enviado === null, 'failed send does not count as sent', marcaAposFalha.data.enviado);
const enviarDeNovo = await req('POST', '/api/mensalidade/resumo/enviar', { competencia: mesTeste }, teseJar);
ok(enviarDeNovo.status === 409 && enviarDeNovo.data.error === 'resumo_enviando', 'second try right after a failure is held back', enviarDeNovo);

// A imagem do grupo vem do app: JPEG cru no corpo (JSON tem teto de 16 KB), competência na query.
const reqImagem = async (rota, bytes, tipo = 'image/jpeg', jarra = teseJar) => {
  const r = await fetch(`${API}/api/mensalidade/resumo/enviar${rota}`, {
    method: 'POST', headers: { 'content-type': tipo, ...(jarra ? { cookie: jarra.header() } : {}) }, body: bytes,
  });
  return { status: r.status, data: await r.json().catch(() => null) };
};
const mesImagem = '2026-10';
const urlImagem = `?competencia=${mesImagem}`;
const imgAnon = await reqImagem(urlImagem, JPEG, 'image/jpeg', null);
ok(imgAnon.status === 401, 'anonymous cannot upload the resumo image', imgAnon);
const imgPlain = await reqImagem(urlImagem, JPEG, 'image/jpeg', plainJar);
ok(imgPlain.status === 403, 'plain member cannot upload the resumo image', imgPlain);
const imgSemCompetencia = await reqImagem('', JPEG);
ok(imgSemCompetencia.status === 400, 'image send without competencia in the query 400', imgSemCompetencia);
const imgFalsa = await reqImagem(urlImagem, new TextEncoder().encode('isto não é uma imagem'));
ok(imgFalsa.status === 422 && imgFalsa.data.error === 'invalid_upload', 'bytes that are not an image are rejected', imgFalsa);
const imgGrande = await reqImagem(urlImagem, new Uint8Array(2.5 * 1024 * 1024));
ok(imgGrande.status === 422 && imgGrande.data.error === 'invalid_upload', 'oversized image body is rejected', imgGrande);
const imgOk = await reqImagem(urlImagem, JPEG);
ok(imgOk.status === 502 && ['whatsapp_not_configured', 'whatsapp_unavailable'].includes(imgOk.data?.error), 'valid JPEG passes validation and fails on the missing WhatsApp key', imgOk);
const marcaImg = await req('GET', '/api/mensalidade/resumo?ano=2026&mes=10', undefined, admin);
const { competenciaHoje: hojeServidor } = await import('../functions/mensalidadeResumo.mjs');
ok(marcaImg.status === 200 && marcaImg.data.enviado === null && marcaImg.data.mesFechado === (mesImagem < hojeServidor()), 'failed image send does not count as sent and the month is flagged closed', { enviado: marcaImg.data?.enviado, mesFechado: marcaImg.data?.mesFechado });
const imgRepetida = await reqImagem(urlImagem, JPEG);
ok(imgRepetida.status === 409 && imgRepetida.data.error === 'resumo_enviando', 'the one-send fence also holds for image uploads', imgRepetida);

// O envio automático (dia 1 e retrato da reunião) usa a MESMA rota do botão, marcado pelo motivo.
// Motivo fora da lista não vale: a chave de envio é montada a partir dele.
const imgMotivoForjado = await reqImagem(`${urlImagem}&motivo=${encodeURIComponent('auto:x')}`, JPEG);
ok(imgMotivoForjado.status === 400 && imgMotivoForjado.data.error === 'invalid_input', 'forged send motivo is rejected', imgMotivoForjado);
const imgMotivoObjeto = await reqImagem(`${urlImagem}&motivo=constructor`, JPEG);
ok(imgMotivoObjeto.status === 400 && imgMotivoObjeto.data.error === 'invalid_input', 'motivo that names an object property is rejected', imgMotivoObjeto);
const imgMotivoPlain = await reqImagem(`${urlImagem}&motivo=reuniao`, JPEG, 'image/jpeg', plainJar);
ok(imgMotivoPlain.status === 403, 'plain member cannot send the resumo with a motivo', imgMotivoPlain);
const imgAuto = await reqImagem(`${urlImagem}&motivo=auto`, JPEG);
ok(imgAuto.status === 409 && imgAuto.data.error === 'resumo_enviando', 'the day-1 send shares the button fence for the month', imgAuto);
const urlRetrato = `${urlImagem}&motivo=reuniao`;
const imgRetrato = await reqImagem(urlRetrato, JPEG);
ok(imgRetrato.status === 502 && ['whatsapp_not_configured', 'whatsapp_unavailable'].includes(imgRetrato.data?.error), 'the meeting retrato has its own fence and reaches WhatsApp', imgRetrato);
const imgRetratoDeNovo = await reqImagem(urlRetrato, JPEG);
ok(imgRetratoDeNovo.status === 409 && imgRetratoDeNovo.data.error === 'resumo_enviando', 'retrato fence does not eat the day-1 resumo', imgRetratoDeNovo);
const meTarefa = await req('GET', '/api/me', undefined, teseJar);
ok(meTarefa.status === 200 && meTarefa.data.resumo_pendente === null, 'without the automatic planilha armed, /api/me hands no image task', meTarefa.data.resumo_pendente);

sec('relatório do ano em planilha: por membro e por mês, XLSX, envio e automático na reunião');
const { calcularRelatorio, renderRelatorioXlsx, nomeRelatorio } = await import('../functions/mensalidadeRelatorio.mjs');
const rr = calcularRelatorio(mm, ll, { ano: 2026, mes: 12, hoje: '2026-12-08' });
ok(rr.membros.length === 3 && rr.mesesConsiderados === 12 && rr.membros.map(m => m.name).join() === 'ALFA,BRAVO,DELTA', 'relatório lista os ativos em ordem alfabética, uma coluna por mês até dezembro', rr.membros.map(m => m.name));
const alfaR = rr.membros[0], deltaR = rr.membros[2];
ok(alfaR.pagos === 11 && alfaR.atrasados === 0 && alfaR.arrecadadoCents === 99000 && alfaR.aPagarCents === 9000 && alfaR.meses[0] === 'pago' && alfaR.meses[11] === 'pendente', 'membro: pagos, arrecadado e mês atual em aberto', alfaR);
ok(deltaR.atrasados === 11 && deltaR.emAbertoCents === 108000 && deltaR.meses[2] === 'atrasado', 'membro sem lançamento: mês passado vira atrasado', { atrasados: deltaR.atrasados, emAberto: deltaR.emAbertoCents });
ok(rr.total.arrecadadoCents === 129000 && rr.total.atrasadoCents === 124000 && rr.total.aPagarCents === 23000 && rr.total.emAbertoCents === 147000 && rr.total.emDiaMes === 0, 'totais do relatório batem com o resumo do ano', rr.total);
ok(rr.porMes.length === 12 && rr.porMes[0].valorCents === 9000 && rr.porMes[0].arrecadadoCents === 14000 && rr.porMes[0].emDia === 2 && rr.porMes[11].emAbertoCents === 23000 && rr.porMes[0].emAbertoCents === 9000, 'resumo por mês soma o valor do clube, arrecadado, em dia e em aberto', rr.porMes[0]);
const rrCurto = calcularRelatorio(mm, ll, { ano: 2026, mes: 8, hoje: '2026-12-08' });
ok(rrCurto.mesesConsiderados === 8 && rrCurto.total.atrasadoCents === 72000 + 10000, 'mês pedido antes do fim do ano corta as colunas e conta tudo como atraso', rrCurto.total);
const xlsxUnit = renderRelatorioXlsx(rr);
ok(xlsxUnit[0] === 0x50 && xlsxUnit[1] === 0x4b && xlsxUnit[2] === 3 && xlsxUnit[3] === 4 && nomeRelatorio(rr) === 'mensalidades-2026-ate-dezembro.xlsx' && new TextDecoder().decode(xlsxUnit).includes('Arrecadado no ano: R$ 1.290,00'), 'planilha é um XLSX (ZIP) com o resumo em reais', xlsxUnit.length);
const planilhaAnon = await req('GET', `/api/mensalidade/relatorio?ano=${anoResumo}&mes=${mesResumo}`);
ok(planilhaAnon.status === 401, 'anonymous cannot read the relatório state', planilhaAnon);
const relRuim = await req('GET', '/api/mensalidade/relatorio.xlsx?ano=2026&mes=0', undefined, admin);
ok(relRuim.status === 400, 'invalid month on the planilha 400', relRuim);
const relEstado = await req('GET', `/api/mensalidade/relatorio?ano=${anoResumo}&mes=${mesResumo}`, undefined, plainJar);
ok(relEstado.status === 200 && relEstado.data.automatico === false && relEstado.data.enviado === null, 'planilha comes with the automatic send off and nothing sent', relEstado.data);
const xlsxRes = await fetch(API + `/api/mensalidade/relatorio.xlsx?ano=${anoResumo}&mes=${mesResumo}`, { headers: { cookie: plainJar.header() } });
const xlsxBytes = new Uint8Array(await xlsxRes.arrayBuffer());
const xlsxEsperado = calcularRelatorio(membrosResumo, lancResumo, { ano: Number(anoResumo), mes: Number(mesResumo), valores: valoresResumo.valores });
ok(xlsxRes.status === 200 && (xlsxRes.headers.get('content-type') || '').includes('spreadsheetml') && xlsxBytes[0] === 0x50 && xlsxBytes[1] === 0x4b, 'any member downloads the year planilha', { status: xlsxRes.status, type: xlsxRes.headers.get('content-type') });
ok(new TextDecoder().decode(xlsxBytes).includes(`Arrecadado no ano: ${brlServidor(xlsxEsperado.total.arrecadadoCents)}`), 'downloaded planilha carries the ledger total of the year');
const relEnviarAnon = await req('POST', '/api/mensalidade/relatorio/enviar', { competencia: mesTeste });
ok(relEnviarAnon.status === 401, 'anonymous cannot send the planilha', relEnviarAnon);
const relEnviarPlain = await req('POST', '/api/mensalidade/relatorio/enviar', { competencia: mesTeste }, plainJar);
ok(relEnviarPlain.status === 403, 'plain member cannot send the planilha', relEnviarPlain);
const relEnviarFalha = await req('POST', '/api/mensalidade/relatorio/enviar', { competencia: mesTeste }, teseJar);
ok(relEnviarFalha.status === 502 && ['whatsapp_not_configured', 'whatsapp_unavailable'].includes(relEnviarFalha.data.error), 'planilha without the WhatsApp key fails safe', relEnviarFalha);
const relAposFalha = await req('GET', `/api/mensalidade/relatorio?ano=${anoResumo}&mes=${mesResumo}`, undefined, admin);
ok(relAposFalha.data.enviado === null, 'failed planilha send is not marked as sent', relAposFalha.data);
const autoPlain = await req('PUT', '/api/mensalidade/relatorio/automatico', { ativo: true }, plainJar);
ok(autoPlain.status === 403, 'plain member cannot arm the automatic send', autoPlain);
const autoTese = await req('PUT', '/api/mensalidade/relatorio/automatico', { ativo: true }, teseJar);
ok(autoTese.status === 403, 'MENSALIDADE função cannot arm the automatic send', autoTese);
const autoRuim = await req('PUT', '/api/mensalidade/relatorio/automatico', { ativo: 'sim' }, admin);
ok(autoRuim.status === 400, 'automatico needs a boolean', autoRuim);
const autoOn = await req('PUT', '/api/mensalidade/relatorio/automatico', { ativo: true }, admin);
const autoLido = await req('GET', `/api/mensalidade/relatorio?ano=${anoResumo}&mes=${mesResumo}`, undefined, admin);
ok(autoOn.status === 200 && autoOn.data.automatico === true && autoLido.data.automatico === true, 'admin arms the automatic send', autoOn);
const reuniaoRel = uuid();
await req('POST', '/api/meetings', { id: reuniaoRel, title: 'Reunião do relatório', kind: 'Ordinária', location: 'Sede', scheduled_at: new Date(Date.now() + 7 * 86400000).toISOString() }, admin);
await req('POST', `/api/meetings/${reuniaoRel}/start`, undefined, admin);
const fimRel = await req('POST', `/api/meetings/${reuniaoRel}/end`, undefined, admin);
// A falha manual acima reserva a competência do teste por 10 minutos; fora dela, a reunião tenta de novo e falha.
const esperadoFim = mesTeste === (await import('../functions/mensalidadeResumo.mjs')).competenciaHoje() ? 'enviando' : 'falhou';
ok(fimRel.status === 200 && fimRel.data.status === 'encerrada' && fimRel.data.relatorio === esperadoFim, 'ending a meeting tries the planilha and keeps the meeting closed', fimRel.data);
const competenciaDoFim = (await import('../functions/mensalidadeResumo.mjs')).competenciaHoje();
ok(fimRel.data.retrato === null, 'o retrato da reunião espera o primeiro envio manual que arma o automático', fimRel.data.retrato);
const relAposReuniao = await req('GET', `/api/mensalidade/relatorio?ano=${competenciaDoFim.slice(0, 4)}&mes=${Number(competenciaDoFim.slice(5))}`, undefined, admin);
ok(relAposReuniao.data.enviado === null, 'the failed automatic send leaves nothing marked as sent', relAposReuniao.data);
const autoOff = await req('PUT', '/api/mensalidade/relatorio/automatico', { ativo: false }, admin);
ok(autoOff.status === 200 && autoOff.data.automatico === false, 'admin disarms the automatic send', autoOff);

sec('atraso lançado no livro-razão ao encerrar a reunião');
const { competenciaHoje: hojeAtr, shiftCompetencia: deslocaAtr } = await import('../functions/mensalidadeResumo.mjs');
const mesFechado = deslocaAtr(hojeAtr(), -1);
const atrasoPlain = await req('PUT', '/api/mensalidade/atrasados/automatico', { ativo: true }, plainJar);
ok(atrasoPlain.status === 403, 'plain member cannot arm the automatic delay', atrasoPlain);
const atrasoRuim = await req('PUT', '/api/mensalidade/atrasados/automatico', { ativo: 'sim' }, admin);
ok(atrasoRuim.status === 400, 'the delay switch needs a boolean', atrasoRuim);
const atrasoOn = await req('PUT', '/api/mensalidade/atrasados/automatico', { ativo: true }, teseJar);
const relComAtraso = await req('GET', `/api/mensalidade/relatorio?ano=${anoResumo}&mes=${mesResumo}`, undefined, admin);
ok(atrasoOn.status === 200 && atrasoOn.data.automatico === true && relComAtraso.data.atrasados === true, 'responsável arms the delay and the panel shows it', atrasoOn);
const antesAtraso = (await req('GET', '/api/mensalidade', undefined, admin)).data;
const reuniaoAtr = uuid();
await req('POST', '/api/meetings', { id: reuniaoAtr, title: 'Reunião do atraso', kind: 'Ordinária', location: 'Sede', scheduled_at: `${mesFechado}-05T20:00:00.000Z` }, admin);
await req('POST', `/api/meetings/${reuniaoAtr}/start`, undefined, admin);
const fimAtr = await req('POST', `/api/meetings/${reuniaoAtr}/end`, undefined, admin);
ok(fimAtr.status === 200 && fimAtr.data.status === 'encerrada' && fimAtr.data.atrasados?.escritos > 0, 'encerrar a reunião ordinária lança os atrasos', fimAtr.data.atrasados);
const depoisAtraso = (await req('GET', '/api/mensalidade', undefined, admin)).data;
const pendenteLancado = depoisAtraso.find(r => r.member_id === plainMemberId && r.competencia === mesTeste);
ok(pendenteLancado?.status === 'atrasado' && pendenteLancado.observacao === 'Acordo registrado', 'pendente com acordo vira atrasado sem perder a observação', pendenteLancado);
const mesSemLinha = antesAtraso.some(r => r.member_id === plainMemberId && r.competencia === mesFechado) ? deslocaAtr(mesFechado, -1) : mesFechado;
const antesSemLinha = !antesAtraso.some(r => r.member_id === plainMemberId && r.competencia === mesSemLinha);
const novaLinha = depoisAtraso.find(r => r.member_id === plainMemberId && r.competencia === mesSemLinha);
ok(antesSemLinha && novaLinha?.status === 'atrasado' && !novaLinha.observacao, 'mês fechado sem lançamento ganha a linha de atraso', { antesSemLinha, novaLinha });
ok(!depoisAtraso.some(r => r.member_id === plainMemberId && r.competencia === hojeAtr()), 'o mês corrente continua no prazo', hojeAtr());
const isentoApos = depoisAtraso.find(r => r.member_id === teseMemberId && r.competencia === '2026-10');
ok(isentoApos?.status === 'isento', 'isento não vira atraso', isentoApos);
const pagosAntes = antesAtraso.filter(r => r.status === 'pago').map(r => `${r.member_id}|${r.competencia}`);
ok(pagosAntes.length > 0 && pagosAntes.every(chave => depoisAtraso.some(r => r.status === 'pago' && `${r.member_id}|${r.competencia}` === chave)), 'nenhum pagamento muda de estado', pagosAntes.length);
const reuniaoAtr2 = uuid();
await req('POST', '/api/meetings', { id: reuniaoAtr2, title: 'Reunião do atraso 2', kind: 'Ordinária', location: 'Sede', scheduled_at: `${mesFechado}-05T20:00:00.000Z` }, admin);
await req('POST', `/api/meetings/${reuniaoAtr2}/start`, undefined, admin);
const fimAtr2 = await req('POST', `/api/meetings/${reuniaoAtr2}/end`, undefined, admin);
ok(fimAtr2.status === 200 && fimAtr2.data.atrasados?.escritos === 0, 'a reunião seguinte não duplica lançamento', fimAtr2.data.atrasados);
const trilhaAtraso = await req('GET', '/api/admin/audit?limit=300', undefined, admin);
ok(trilhaAtraso.data.items.some(e => e.action === 'mensalidade_atrasados_automatico') && trilhaAtraso.data.items.some(e => e.action === 'mensalidade_atrasados_marcados'), 'auditoria registra a chave e os lançamentos', trilhaAtraso.data.items.slice(0, 6).map(e => e.action));
await req('PUT', '/api/mensalidade/atrasados/automatico', { ativo: false }, teseJar);
const reuniaoAtr3 = uuid();
await req('POST', '/api/meetings', { id: reuniaoAtr3, title: 'Reunião sem atraso', kind: 'Ordinária', location: 'Sede', scheduled_at: `${mesFechado}-05T20:00:00.000Z` }, admin);
await req('POST', `/api/meetings/${reuniaoAtr3}/start`, undefined, admin);
const fimAtr3 = await req('POST', `/api/meetings/${reuniaoAtr3}/end`, undefined, admin);
ok(fimAtr3.status === 200 && fimAtr3.data.atrasados === null, 'desligada a chave, nenhum atraso é lançado', fimAtr3.data.atrasados);
await req('DELETE', `/api/meetings/${reuniaoAtr}`, undefined, admin);
await req('DELETE', `/api/meetings/${reuniaoAtr2}`, undefined, admin);
await req('DELETE', `/api/meetings/${reuniaoAtr3}`, undefined, admin);

sec('a imagem do grupo no automático: quem mexe na planilha desenha, o PNG do servidor é a reserva');
const mesPassado = deslocaAtr(hojeAtr(), -1);
// No console local todo clube vive sob o dono 'local-a' (mesmo dono das fixtures), e é essa id que monta a chave.
const chaveAuto = 'mensalidade_resumo:local-a:auto';
// As seções anteriores já tentaram mandar 2026-11 (e falharam por falta de chave): limpa a marca para ver o começo do mês.
await (await ctl('semar', { lock_key: `mensalidade_resumo:local-a:${mesPassado}`, record: {} })).json();
// O primeiro envio manual bem-sucedido é o que arma o automático; como o WhatsApp local está desligado, a marca é semeada.
await (await ctl('semar', { lock_key: chaveAuto, record: { armado_em: new Date().toISOString(), competencia: mesPassado } })).json();
const meArmado = await req('GET', '/api/me', undefined, admin);
ok(meArmado.status === 200 && meArmado.data.resumo_pendente === mesPassado, 'o resumo do dia 1 vira tarefa do app para quem edita a planilha', meArmado.data.resumo_pendente);
const meTarefaRepetida = await req('GET', '/api/me', undefined, admin);
ok(meTarefaRepetida.data.resumo_pendente === mesPassado, 'a tarefa segue oferecida enquanto ninguém entrega', meTarefaRepetida.data.resumo_pendente);
const meOutro = await req('GET', '/api/me', undefined, plainJar);
ok(meOutro.status === 200 && meOutro.data.resumo_pendente === null, 'quem não edita a planilha não recebe a tarefa', meOutro.data.resumo_pendente);
// Tarefa abandonada (app fechado no meio): depois de 10 minutos o servidor assume com o próprio PNG.
await (await ctl('semar', { lock_key: `mensalidade_resumo:local-a:${mesPassado}`, record: { competencia: mesPassado, pedido_app_em: '2020-01-01T00:00:00.000Z' } })).json();
const meVencida = await req('GET', '/api/me', undefined, admin);
ok(meVencida.data.resumo_pendente === null, 'a tarefa vencida sai da lista do app e o servidor tenta o PNG', meVencida.data.resumo_pendente);
const reuniaoRetrato = uuid();
await req('POST', '/api/meetings', { id: reuniaoRetrato, title: 'Reunião do retrato', kind: 'Ordinária', location: 'Sede', scheduled_at: `${mesPassado}-05T20:00:00.000Z` }, admin);
await req('POST', `/api/meetings/${reuniaoRetrato}/start`, undefined, admin);
const fimRetrato = await req('POST', `/api/meetings/${reuniaoRetrato}/end`, undefined, admin);
ok(fimRetrato.status === 200 && fimRetrato.data.status === 'encerrada' && fimRetrato.data.retrato === 'pelo_app' && fimRetrato.data.retrato_competencia === mesPassado, 'o retrato do fim da reunião também é entregue ao app', fimRetrato.data);
const resumoAposRetrato = await req('GET', `/api/mensalidade/resumo?ano=${mesPassado.slice(0, 4)}&mes=${Number(mesPassado.slice(5))}`, undefined, admin);
ok(resumoAposRetrato.status === 200 && resumoAposRetrato.data.enviado === null, 'a tarefa do app não marca o mês como enviado', resumoAposRetrato.data.enviado);
await req('DELETE', `/api/meetings/${reuniaoRetrato}`, undefined, admin);

const valorPlain = await req('PUT', '/api/mensalidade/valor', { member_id: plainMemberId, mensalidade_cents: 5000 }, plainJar);
ok(valorPlain.status === 403, 'plain member cannot set the value', valorPlain);
const valorTese = await req('PUT', '/api/mensalidade/valor', { member_id: plainMemberId, mensalidade_cents: 5000 }, teseJar);
ok(valorTese.status === 200 && valorTese.data.mensalidade_cents === 5000, 'responsável sets a member value', valorTese);
const valorLido = (await req('GET', '/api/members', undefined, admin)).data.find(m => m.id === plainMemberId);
const comValor = await req('GET', `/api/mensalidade/resumo?ano=${anoResumo}&mes=${mesResumo}`, undefined, admin);
const membrosComValor = (await req('GET', '/api/members', undefined, admin)).data;
const esperadoComValor = calcularResumo(membrosComValor.filter(m => m.active), lancResumo, { ano: Number(anoResumo), mes: mesResumo, valores: valoresResumo.valores });
ok(valorLido.mensalidade_cents === 5000 && comValor.data.emAbertoCents === esperadoComValor.emAbertoCents && comValor.data.emAbertoCents < esperado.emAbertoCents, 'member value changes what the member owes in the resumo', { antes: esperado.emAbertoCents, depois: comValor.data.emAbertoCents });
const valorBaixo = await req('PUT', '/api/mensalidade/valor', { member_id: plainMemberId, mensalidade_cents: 50 }, teseJar);
ok(valorBaixo.status === 400, 'value below R$1 rejected', valorBaixo);
const valorTexto = await req('PUT', '/api/mensalidade/valor', { member_id: plainMemberId, mensalidade_cents: '70' }, teseJar);
ok(valorTexto.status === 400, 'non integer value rejected', valorTexto);
const valorNinguem = await req('PUT', '/api/mensalidade/valor', { member_id: uuid(), mensalidade_cents: 7000 }, teseJar);
ok(valorNinguem.status === 404, 'unknown member 404 on value', valorNinguem);
const valorReseta = await req('PUT', '/api/mensalidade/valor', { member_id: plainMemberId, mensalidade_cents: null }, teseJar);
const valorZerado = (await req('GET', '/api/members', undefined, admin)).data.find(m => m.id === plainMemberId);
ok(valorReseta.status === 200 && valorZerado.mensalidade_cents === null, 'null value returns to the club default', valorZerado);

sec('valor do clube: R$ 90 no ano todo, reajuste vale só do mês escolhido em diante');
const { valoresEmVigor, MENSALIDADE_PADRAO_CENTS: PADRAO_CLUBE } = await import('../functions/mensalidadeResumo.mjs');
ok(PADRAO_CLUBE === 9000, 'valor padrão do clube é R$ 90', PADRAO_CLUBE);
ok(valoresEmVigor([])('2026-01') === 9000 && valoresEmVigor([])('2026-12') === 9000 && valoresEmVigor(null)('2026-06') === 9000, 'sem histórico, o ano inteiro é R$ 90');
const vig = valoresEmVigor([{ competencia: '2026-08', valor_cents: 12000 }, { competencia: '2026-04', valor_cents: 11000 }, { competencia: '2026-13', valor_cents: 500 }, { competencia: '2026-09', valor_cents: 0 }]);
ok(vig('2026-03') === 9000 && vig('2026-04') === 11000 && vig('2026-07') === 11000 && vig('2026-08') === 12000 && vig('2027-05') === 12000, 'reajuste vale do mês dele em diante, linha ruim é ignorada', [vig('2026-03'), vig('2026-08'), vig('2027-05')]);
const reajMeio = [{ competencia: '2026-07', valor_cents: 11000 }];
const calcReaj = calcularResumo(mm, ll, { ano: 2026, mes: 12, hoje: '2026-12-08', valores: reajMeio });
ok(calcReaj.valorPadraoCents === 11000 && calcReaj.arrecadadoAnoCents === 139000 && calcReaj.atrasadoCents === 134000 && calcReaj.aPagarCents === 27000 && calcReaj.emAbertoCents === 161000, 'reajuste em julho entra na conta de julho a dezembro', calcReaj);
ok(calcReaj.devem.find(d => d.name === 'DELTA').atrasadoCents === 54000 + 55000, 'meses antes do reajuste continuam cobrados pelo valor da época', calcReaj.devem.find(d => d.name === 'DELTA'));
const rrReaj = calcularRelatorio(mm, ll, { ano: 2026, mes: 12, hoje: '2026-12-08', valores: reajMeio });
ok(rrReaj.faixas.length === 2 && rrReaj.faixas[0].de === 1 && rrReaj.faixas[0].ate === 6 && rrReaj.faixas[1].valorCents === 11000 && rrReaj.porMes[5].valorCents === 9000 && rrReaj.porMes[6].valorCents === 11000, 'planilha guarda as faixas de valor do ano', rrReaj.faixas);
ok(new TextDecoder().decode(renderRelatorioXlsx(rrReaj)).includes('JAN–JUN R$ 90,00 · JUL–DEZ R$ 110,00'), 'planilha mostra o valor do clube por época');
const { mesesDoRecorte, MENSALIDADE_DESDE } = await import('../functions/mensalidadeResumo.mjs');
ok(MENSALIDADE_DESDE === '2026-01', 'o livro-razão do clube começa em janeiro de 2026', MENSALIDADE_DESDE);
ok(mesesDoRecorte(2025, 12, '2026-12-08').meses.length === 0 && mesesDoRecorte(2025, 12, '2026-12-08').de === null, '2025 inteiro fica fora da conta', mesesDoRecorte(2025, 12, '2026-12-08'));
ok(mesesDoRecorte(2026, 12, '2026-12-08').meses.join() === '1,2,3,4,5,6,7,8,9,10,11,12', '2026 percorre janeiro a dezembro', mesesDoRecorte(2026, 12, '2026-12-08').meses);
ok(mesesDoRecorte(2027, 3, '2026-12-08').meses.length === 0, 'ano que ainda não chegou não tem meses', mesesDoRecorte(2027, 3, '2026-12-08'));
const resumo25 = calcularResumo(mm, ll, { ano: 2025, mes: 12, hoje: '2026-12-08' });
ok(resumo25.membros > 0 && resumo25.devem.length === 0 && resumo25.atrasadoCents === 0 && resumo25.aPagarCents === 0 && resumo25.emAbertoCents === 0 && resumo25.mesesConsiderados === 0, 'antes de 2026 não existe atraso inventado', resumo25);
const rel25 = calcularRelatorio(mm, ll, { ano: 2025, mes: 12, hoje: '2026-12-08' });
const xls25 = new TextDecoder().decode(renderRelatorioXlsx(rel25));
ok(rel25.porMes.length === 0 && rel25.faixas.length === 0 && rel25.membros.every(m => m.meses.length === 0 && m.emAbertoCents === 0), 'planilha de 2025 sai vazia', rel25.porMes);
ok(xls25.includes('sem mensalidades em 2025'), 'planilha avisa que aquele ano não tem mensalidade');
const resumoJan = calcularResumo(mm, ll, { ano: 2026, mes: 1, hoje: '2026-12-08', valores: [{ competencia: '2026-04', valor_cents: 11000 }] });
ok(resumoJan.desdeMes === 1 && resumoJan.ateMes === 1 && resumoJan.valorPadraoCents === 9000 && resumoJan.mesesConsiderados === 1, 'janero de 2026 é o primeiro mês possível', resumoJan);
const clubeAnon = await req('GET', '/api/mensalidade/valores');
ok(clubeAnon.status === 401, 'anonymous cannot read the club value history', clubeAnon.status);
const clubeLido = await req('GET', '/api/mensalidade/valores', undefined, plainJar);
ok(clubeLido.status === 200 && clubeLido.data.padraoCents === 9000 && clubeLido.data.vigenteCents === 9000 && Array.isArray(clubeLido.data.valores), 'any member reads the club value and its history', clubeLido.data);
const clubeRuim = await req('PUT', '/api/mensalidade/valores', { competencia: '2026-13', valor_cents: 11000 }, admin);
ok(clubeRuim.status === 400, 'invalid competence on the club value 400', clubeRuim);
const clubeBaixo = await req('PUT', '/api/mensalidade/valores', { competencia: '2027-02', valor_cents: 50 }, admin);
ok(clubeBaixo.status === 400, 'club value below R$1 rejected', clubeBaixo);
const clubeFrase = await req('PUT', '/api/mensalidade/valores', { competencia: '2027-02', valor_cents: '110' }, admin);
ok(clubeFrase.status === 400, 'non integer club value rejected', clubeFrase);
const clubeSozinho = await req('PUT', '/api/mensalidade/valores', { valor_cents: 11000 }, admin);
ok(clubeSozinho.status === 400, 'club value without a competence 400', clubeSozinho);
const clubePlain = await req('PUT', '/api/mensalidade/valores', { competencia: '2027-02', valor_cents: 11000 }, plainJar);
ok(clubePlain.status === 403, 'plain member cannot set the club value', clubePlain);
const clubeTese = await req('PUT', '/api/mensalidade/valores', { competencia: '2027-02', valor_cents: 11000, observacao: 'Reajuste anual' }, teseJar);
ok(clubeTese.status === 201 && clubeTese.data.competencia === '2027-02' && clubeTese.data.valor_cents === 11000 && clubeTese.data.observacao === 'Reajuste anual', 'responsável registra o reajuste com a competência', clubeTese);
const clubeCorrige = await req('PUT', '/api/mensalidade/valores', { competencia: '2027-02', valor_cents: 12000, observacao: null }, admin);
ok(clubeCorrige.status === 200 && clubeCorrige.data.valor_cents === 12000, 'second write on the same competence corrects it', clubeCorrige);
const clubeHistorico = await req('GET', '/api/mensalidade/valores', undefined, admin);
ok(clubeHistorico.data.valores.filter(v => v.competencia === '2027-02').length === 1 && clubeHistorico.data.vigenteCents === 9000, 'uma linha por competência e o reajuste futuro não muda o mês atual', clubeHistorico.data);
const compAlvo = `${anoResumo}-${String(mesResumo).padStart(2, '0')}`;
const clubeAno = await req('PUT', '/api/mensalidade/valores', { competencia: compAlvo, valor_cents: 11000, observacao: 'Teste de reajuste' }, teseJar);
const resumoReaj = await req('GET', `/api/mensalidade/resumo?ano=${anoResumo}&mes=${mesResumo}`, undefined, admin);
const historicoAgora = (await req('GET', '/api/mensalidade/valores', undefined, admin)).data.valores;
const esperadoReaj = calcularResumo(membrosResumo, lancResumo, { ano: Number(anoResumo), mes: mesResumo, valores: historicoAgora });
ok(clubeAno.status === 201 && resumoReaj.data.valorPadraoCents === 11000 && resumoReaj.data.emAbertoCents === esperadoReaj.emAbertoCents && resumoReaj.data.emAbertoCents > esperado.emAbertoCents, 'o reajuste entra na conta do resumo do mês', { antes: esperado.emAbertoCents, depois: resumoReaj.data.emAbertoCents });
const planilhaReaj = new TextDecoder().decode(new Uint8Array(await (await fetch(API + `/api/mensalidade/relatorio.xlsx?ano=${anoResumo}&mes=${mesResumo}`, { headers: { cookie: admin.header() } })).arrayBuffer()));
ok(planilhaReaj.includes('Valor do clube:') && planilhaReaj.includes('R$ 90,00') && planilhaReaj.includes('R$ 110,00'), 'a planilha baixada traz o valor do clube de cada mês');
const clubeDelAnon = await req('DELETE', `/api/mensalidade/valores?competencia=${compAlvo}`);
ok(clubeDelAnon.status === 401, 'anonymous cannot remove a club value', clubeDelAnon.status);
const clubeDelPlain = await req('DELETE', `/api/mensalidade/valores?competencia=${compAlvo}`, undefined, plainJar);
ok(clubeDelPlain.status === 403, 'plain member cannot remove a club value', clubeDelPlain);
const clubeDelRuim = await req('DELETE', '/api/mensalidade/valores?competencia=2027', undefined, admin);
ok(clubeDelRuim.status === 400, 'invalid competence on delete 400', clubeDelRuim);
const clubeDelVazio = await req('DELETE', '/api/mensalidade/valores?competencia=1999-01', undefined, admin);
ok(clubeDelVazio.status === 404, 'unknown competence has no club value to remove', clubeDelVazio);
const clubeDel = await req('DELETE', `/api/mensalidade/valores?competencia=${compAlvo}`, undefined, admin);
const resumoDepois = await req('GET', `/api/mensalidade/resumo?ano=${anoResumo}&mes=${mesResumo}`, undefined, admin);
ok(clubeDel.status === 200 && clubeDel.data.ok === true && resumoDepois.data.emAbertoCents === esperado.emAbertoCents, 'remover o reajuste devolve a conta de antes', resumoDepois.data.emAbertoCents);
const clubeLimpa = await req('DELETE', '/api/mensalidade/valores?competencia=2027-02', undefined, admin);
const clubeZero = await req('GET', '/api/mensalidade/valores', undefined, admin);
ok(clubeLimpa.status === 200 && clubeZero.data.valores.length === 0 && clubeZero.data.vigenteCents === 9000, 'histórico limpo volta ao padrão do clube', clubeZero.data);
await req('DELETE', '/api/users/' + plainUserId, undefined, admin);
const delPlain = await req('DELETE', '/api/members/' + plainMemberId, undefined, admin);
ok(delPlain.status === 200, 'delete member with mensalidade rows', delPlain);
const afterDel = await req('GET', '/api/mensalidade', undefined, admin);
ok(!afterDel.data.some(r => r.member_id === plainMemberId), 'mensalidade rows cascade on member delete', afterDel.data.length);
await req('DELETE', '/api/users/' + teseUserId, undefined, admin);
const delTese = await req('DELETE', '/api/members/' + teseMemberId, undefined, admin);
ok(delTese.status === 200, 'delete responsável member', delTese);
const afterBoth = await req('GET', '/api/mensalidade', undefined, admin);
ok(!afterBoth.data.some(r => r.member_id === teseMemberId), 'rows cascade for the responsável member too', afterBoth.data.length);

sec('contas do clube: só diretoria lê e lança, comprovante vai e volta');
const mesConta = '2026-11';
const contas0 = await req('GET', '/api/contas', undefined, admin);
ok(contas0.status === 200 && Array.isArray(contas0.data) && contas0.data.length >= 4, 'admin reads the contas ledger', contas0.status);
const aluguelFixture = contas0.data.find(c => c.categoria === 'Aluguel' && c.competencia === mesConta);
ok(aluguelFixture && aluguelFixture.valor_cents === 185000 && aluguelFixture.comprovante_path === undefined && aluguelFixture.has_comprovante === false, 'contas row hides the storage path', aluguelFixture);
const aluguelMesAtual = contas0.data.find(c => c.categoria === 'Aluguel' && c.has_comprovante);
ok(aluguelMesAtual && Number.isInteger(aluguelMesAtual.comprovante_version), 'fixture receipt exposes version, never path', aluguelMesAtual);
const anonContas = await req('GET', '/api/contas');
ok(anonContas.status === 401, 'anonymous cannot read contas', anonContas.status);

const consMemberId = uuid(), consUserId = uuid();
await req('POST', '/api/members', { id: consMemberId, name: 'Teste Conselho', cargo: 'CONSELHO', funcao: 'SECRETARIO', patch: 'FULL PATCH' }, admin);
const consCreated = await req('POST', '/api/users', { id: consUserId, name: 'Teste Conselho', member_id: consMemberId }, admin);
const consJar = jar();
await req('POST', '/api/auth/accept-invite', { token: consCreated.data.invite_token, email: 'conselho@carniceiros.mc', password: 'SenhaCons123' }, consJar);
const consMe = await req('GET', '/api/me', undefined, consJar);
ok(consMe.data.level === 'membro' && consMe.data.can_contas === false, 'CONSELHO cargo can_contas=false', consMe.data);
const consRead = await req('GET', '/api/contas', undefined, consJar);
ok(consRead.status === 403 && consRead.data.error === 'forbidden', 'conselho cannot read contas', consRead.status);
const consWrite = await req('PUT', '/api/contas', { categoria: 'Luz', competencia: mesConta, status: 'pago' }, consJar);
ok(consWrite.status === 403, 'conselho cannot write contas', consWrite.status);
const consIntent = await req('POST', '/api/contas/luz/' + mesConta + '/comprovante', undefined, consJar);
ok(consIntent.status === 403, 'conselho cannot request a receipt upload', consIntent.status);

const dirMemberId = uuid(), dirUserId = uuid();
await req('POST', '/api/members', { id: dirMemberId, name: 'Teste Diretoria Contas', cargo: 'DIRETORIA', funcao: 'FINANCEIRO', patch: 'FULL PATCH' }, admin);
const dirCreated = await req('POST', '/api/users', { id: dirUserId, name: 'Teste Diretoria Contas', member_id: dirMemberId }, admin);
const dirJar = jar();
await req('POST', '/api/auth/accept-invite', { token: dirCreated.data.invite_token, email: 'dircontas@carniceiros.mc', password: 'SenhaDir123' }, dirJar);
const dirMe = await req('GET', '/api/me', undefined, dirJar);
ok(dirMe.data.can_contas === true && dirMe.data.can_mensalidade === false, 'DIRETORIA cargo can_contas=true, no mensalidade rights', dirMe.data);
const mesNovo = '2026-08';
const contaCreate = await req('PUT', '/api/contas', { categoria: 'Água', competencia: mesNovo, status: 'pago', valor_cents: 21480, vencimento: mesNovo + '-10', observacao: 'Boleto pago no Pix' }, dirJar);
ok(contaCreate.status === 201 && contaCreate.data.valor_cents === 21480 && contaCreate.data.has_comprovante === false, 'diretoria launches agua', contaCreate);
const contaUpdate = await req('PUT', '/api/contas', { categoria: 'Água', competencia: mesNovo, status: 'pago', valor_cents: 22000, vencimento: mesNovo + '-10', observacao: 'Segunda via' }, dirJar);
ok(contaUpdate.status === 200 && contaUpdate.data.id === contaCreate.data.id && contaUpdate.data.valor_cents === 22000, 'same competence updates the single row', contaUpdate);
const badCat = await req('PUT', '/api/contas', { categoria: 'Gasolina', competencia: mesConta, status: 'pago' }, admin);
ok(badCat.status === 400, 'fixed categories only', badCat.status);
const badMes = await req('PUT', '/api/contas', { categoria: 'Luz', competencia: '2026-13', status: 'pago' }, admin);
ok(badMes.status === 400, 'invalid competence 400', badMes.status);
const badEstado = await req('PUT', '/api/contas', { categoria: 'Luz', competencia: mesConta, status: 'quitado' }, admin);
ok(badEstado.status === 400, 'invalid status 400', badEstado.status);
const badValor = await req('PUT', '/api/contas', { categoria: 'Luz', competencia: mesConta, status: 'pago', valor_cents: 12.5 }, admin);
ok(badValor.status === 400, 'cents must be integers', badValor.status);
const badVenc = await req('PUT', '/api/contas', { categoria: 'Luz', competencia: mesConta, status: 'pago', vencimento: '10/11/2026' }, admin);
ok(badVenc.status === 400, 'invalid due date 400', badVenc.status);
const emptyLaunch = await req('PUT', '/api/contas', { categoria: 'Luz', competencia: '2026-09', status: 'pendente' }, admin);
ok(emptyLaunch.status === 200 && emptyLaunch.data.removed === true, 'empty launch does not create a row', emptyLaunch);
const afterEmpty = await req('GET', '/api/contas', undefined, admin);
ok(!afterEmpty.data.some(c => c.categoria === 'Luz' && c.competencia === '2026-09'), 'removed row stays absent', afterEmpty.data.length);
const clearAgua = await req('PUT', '/api/contas', { categoria: 'Água', competencia: mesNovo, status: 'pendente' }, admin);
ok(clearAgua.status === 200 && clearAgua.data.removed === true, 'clearing a paid account removes it', clearAgua);

const recIntent = await req('POST', '/api/contas/luz/' + mesConta + '/comprovante', undefined, dirJar);
ok(recIntent.status === 201 && recIntent.data.signedUrl, 'receipt upload intent', recIntent.data);
const recUp = await fetch(BASE + recIntent.data.signedUrl, { method: 'PUT', headers: { 'content-type': 'image/jpeg' }, body: JPEG });
ok(recUp.status === 200, 'receipt PUT to signed url', { status: recUp.status });
const recConfirm = await req('POST', '/api/contas/luz/' + mesConta + '/comprovante/confirm', undefined, dirJar);
ok(recConfirm.status === 200 && recConfirm.data.has_comprovante === true && recConfirm.data.categoria === 'Luz' && Number.isInteger(recConfirm.data.comprovante_version), 'confirm creates the row from the receipt', recConfirm);
const recProxy = await fetch(API + '/api/contas/luz/' + mesConta + '/comprovante?v=' + recConfirm.data.comprovante_version, { headers: { cookie: dirJar.header() } });
const proxyType = recProxy.headers.get('content-type');
ok(recProxy.status === 200 && proxyType === 'image/jpeg' && (recProxy.headers.get('content-disposition') || '').includes('inline'), 'receipt served inline with its real type', { status: recProxy.status, proxyType });
ok((recProxy.headers.get('vary') || '').includes('cookie'), 'receipt response varies by cookie', recProxy.headers.get('vary'));
const consGetReceipt = await fetch(API + '/api/contas/luz/' + mesConta + '/comprovante', { headers: { cookie: consJar.header() } });
ok(consGetReceipt.status === 403, 'conselho cannot fetch the receipt file', { status: consGetReceipt.status });
const anonGetReceipt = await fetch(API + '/api/contas/luz/' + mesConta + '/comprovante');
ok(anonGetReceipt.status === 401, 'anonymous cannot fetch the receipt file', { status: anonGetReceipt.status });
const missingReceipt = await req('GET', '/api/contas/internet/2026-09/comprovante', undefined, admin);
ok(missingReceipt.status === 404, 'receipt without an attached file 404', missingReceipt.status);
const wrongIntent = await req('POST', '/api/contas/pneu/' + mesConta + '/comprovante', undefined, admin);
ok(wrongIntent.status === 400, 'unknown category slug 400', wrongIntent.status);
const badTypeIntent = await req('POST', '/api/contas/internet/2026-09/comprovante', undefined, admin);
const badTypeUp = await fetch(BASE + badTypeIntent.data.signedUrl, { method: 'PUT', headers: { 'content-type': 'text/plain' }, body: 'nao-e-comprovante' });
const badTypeConfirm = await req('POST', '/api/contas/internet/2026-09/comprovante/confirm', undefined, admin);
ok(badTypeIntent.status === 201 && badTypeUp.status === 200 && badTypeConfirm.status === 422 && badTypeConfirm.data.error === 'invalid_receipt', 'non-image/non-pdf upload rejected at confirm', { intent: badTypeIntent.status, up: badTypeUp.status, confirm: badTypeConfirm.status, data: badTypeConfirm.data });
const receiptAfterBad = await req('GET', '/api/contas', undefined, admin);
ok(!receiptAfterBad.data.some(c => c.categoria === 'Internet' && c.competencia === '2026-09'), 'rejected receipt leaves no row', receiptAfterBad.data.length);
sec('leitura de comprovante por IA');
// Linha que nasce só do arquivo anexado: a IA preenche valor, vencimento e situação.
const vazio = '2026-06';
const lzIntent = await req('POST', '/api/contas/luz/' + vazio + '/comprovante', undefined, admin);
const lzUp = await fetch(BASE + lzIntent.data.signedUrl, { method: 'PUT', headers: { 'content-type': 'image/jpeg' }, body: JPEG });
const lzConfirm = await req('POST', '/api/contas/luz/' + vazio + '/comprovante/confirm', undefined, admin);
ok(lzIntent.status === 201 && lzUp.status === 200 && lzConfirm.status === 200 && lzConfirm.data.valor_cents === null, 'receipt alone creates an empty luz row', { intent: lzIntent.status, up: lzUp.status, confirm: lzConfirm.status, data: lzConfirm.data });
const parseLuz = await req('POST', '/api/contas/luz/' + vazio + '/comprovante/parse', undefined, admin);
ok(parseLuz.status === 200 && parseLuz.data.leitura?.pago === true && parseLuz.data.conta?.valor_cents === 43900
  && parseLuz.data.conta?.status === 'pago' && parseLuz.data.conta?.vencimento === vazio + '-15', 'AI read fills the value and marks the bill paid', parseLuz.data);
const parseLuzRe = await req('POST', '/api/contas/luz/' + vazio + '/comprovante/parse', undefined, admin);
ok(parseLuzRe.status === 200 && parseLuzRe.data.conta.valor_cents === 43900 && !!parseLuzRe.data.conta.observacao, 'second read is idempotent on the row', parseLuzRe.data.conta);
const parseCons = await req('POST', '/api/contas/luz/' + vazio + '/comprovante/parse', undefined, consJar);
ok(parseCons.status === 403 && parseCons.data.error === 'forbidden', 'conselho cannot trigger a receipt read', parseCons.data);
const parseMissing = await req('POST', '/api/contas/internet/2026-07/comprovante/parse', undefined, admin);
ok(parseMissing.status === 409 && parseMissing.data.error === 'receipt_missing', 'parse without an attached receipt 409', parseMissing.data);
const parseGet = await fetch(API + '/api/contas/luz/' + vazio + '/comprovante/parse', { headers: { cookie: admin.header() } });
ok(parseGet.status === 404, 'GET on the parse route 404', parseGet.status);
const parseAnon = await req('POST', '/api/contas/luz/' + vazio + '/comprovante/parse');
ok(parseAnon.status === 401, 'anonymous cannot trigger a receipt read', parseAnon.status);

// PDF continua sendo só anexo: a visão recusa com mensagem própria.
const pdfMes = '2026-07';
const pdfIntent = await req('POST', '/api/contas/internet/' + pdfMes + '/comprovante', undefined, admin);
const pdfUp = await fetch(BASE + pdfIntent.data.signedUrl, { method: 'PUT', headers: { 'content-type': 'application/pdf' }, body: new TextEncoder().encode('%PDF-1.4 boleto de internet %%EOF') });
const pdfConfirm = await req('POST', '/api/contas/internet/' + pdfMes + '/comprovante/confirm', undefined, admin);
const pdfParse = await req('POST', '/api/contas/internet/' + pdfMes + '/comprovante/parse', undefined, admin);
const pdfRow = (await req('GET', '/api/contas', undefined, admin)).data.find(c => c.categoria === 'Internet' && c.competencia === pdfMes);
ok(pdfUp.status === 200 && pdfConfirm.status === 200 && pdfParse.status === 422 && pdfParse.data.error === 'ai_receipt_unsupported'
  && pdfRow?.valor_cents === null && pdfRow?.status === 'pendente', 'PDF receipt is refused by the reader and stays untouched', { up: pdfUp.status, confirm: pdfConfirm.status, parse: pdfParse.status, data: pdfParse.data, row: pdfRow });

// A prévia em JPEG do PDF é feita no aparelho: sem anexo não existe, e exige o mesmo guard de contas.
const leituraSemAnexo = await req('POST', '/api/contas/internet/2026-08/comprovante/leitura', undefined, admin);
const leituraGet = await fetch(API + '/api/contas/internet/' + pdfMes + '/comprovante/leitura', { headers: { cookie: admin.header() } });
const leituraCons = await req('POST', '/api/contas/internet/' + pdfMes + '/comprovante/leitura', undefined, consJar);
ok(leituraSemAnexo.status === 409 && leituraSemAnexo.data.error === 'receipt_missing' && leituraGet.status === 404 && leituraCons.status === 403,
  'preview upload needs the attached receipt and the contas guard', { semAnexo: leituraSemAnexo.status, get: leituraGet.status, cons: leituraCons.status });
const prevIntent = await req('POST', '/api/contas/internet/' + pdfMes + '/comprovante/leitura', undefined, admin);
const prevUp = await fetch(BASE + prevIntent.data.signedUrl, { method: 'PUT', headers: { 'content-type': 'image/jpeg' }, body: JPEG });
const parsePrev = await req('POST', '/api/contas/internet/' + pdfMes + '/comprovante/parse', undefined, admin);
const linhaPrev = (await req('GET', '/api/contas', undefined, admin)).data.find(c => c.categoria === 'Internet' && c.competencia === pdfMes);
ok(prevIntent.status === 201 && prevUp.status === 200 && parsePrev.status === 200 && !!parsePrev.data.leitura
  && linhaPrev?.valor_cents === 15990 && linhaPrev?.status === 'pago' && linhaPrev?.vencimento === pdfMes + '-20',
  'the device-made JPEG preview lets a PDF receipt be read', { intent: prevIntent.status, up: prevUp.status, parse: parsePrev.status, row: linhaPrev });
// Prévia que não é imagem de verdade nunca chega à visão: o PDF anexado volta a ser recusado.
const prevRuimIntent = await req('POST', '/api/contas/internet/' + pdfMes + '/comprovante/leitura', undefined, admin);
const prevRuim = await fetch(BASE + prevRuimIntent.data.signedUrl, { method: 'PUT', headers: { 'content-type': 'image/jpeg' }, body: new TextEncoder().encode('%PDF-1.4 forjado') });
const parseRuim = await req('POST', '/api/contas/internet/' + pdfMes + '/comprovante/parse', undefined, admin);
ok(prevRuim.status === 200 && parseRuim.status === 422 && parseRuim.data.error === 'ai_receipt_unsupported',
  'a preview without an image signature is never sent to the reader', { up: prevRuim.status, parse: parseRuim.status, data: parseRuim.data });
// Trocar ou remover o anexo limpa a prévia: não sobra leitura de um arquivo antigo.
const pdfDel = await req('DELETE', '/api/contas/internet/' + pdfMes + '/comprovante', undefined, admin);
const reIntent = await req('POST', '/api/contas/internet/' + pdfMes + '/comprovante', undefined, admin);
await fetch(BASE + reIntent.data.signedUrl, { method: 'PUT', headers: { 'content-type': 'application/pdf' }, body: new TextEncoder().encode('%PDF-1.4 boleto de internet %%EOF') });
await req('POST', '/api/contas/internet/' + pdfMes + '/comprovante/confirm', undefined, admin);
const parseDepoisDaTroca = await req('POST', '/api/contas/internet/' + pdfMes + '/comprovante/parse', undefined, admin);
ok(pdfDel.status === 200 && parseDepoisDaTroca.status === 422, 'replacing a receipt clears the old preview', { del: pdfDel.status, parse: parseDepoisDaTroca.status });

// O que a diretoria já digitou não é sobrescrito; falha da IA não altera a linha.
const cheio = '2026-05';
await req('PUT', '/api/contas', { categoria: 'Água', competencia: cheio, status: 'atrasado', valor_cents: 99000, vencimento: cheio + '-03', observacao: 'Digitado à mão' }, admin);
const cheioIntent = await req('POST', '/api/contas/agua/' + cheio + '/comprovante', undefined, admin);
await fetch(BASE + cheioIntent.data.signedUrl, { method: 'PUT', headers: { 'content-type': 'image/jpeg' }, body: JPEG });
await req('POST', '/api/contas/agua/' + cheio + '/comprovante/confirm', undefined, admin);
await ctl('ai-fail');
const parseFail = await req('POST', '/api/contas/agua/' + cheio + '/comprovante/parse', undefined, admin);
const linhaFalha = (await req('GET', '/api/contas', undefined, admin)).data.find(c => c.categoria === 'Água' && c.competencia === cheio);
ok(parseFail.status === 503 && parseFail.data.error === 'ai_service_unavailable' && linhaFalha?.status === 'atrasado' && linhaFalha?.valor_cents === 99000, 'a failed AI read leaves the row untouched', { status: parseFail.status, data: parseFail.data, row: linhaFalha });
const parseAgua = await req('POST', '/api/contas/agua/' + cheio + '/comprovante/parse', undefined, admin);
ok(parseAgua.status === 200 && parseAgua.data.conta.valor_cents === 99000 && parseAgua.data.conta.vencimento === cheio + '-03'
  && parseAgua.data.conta.observacao === 'Digitado à mão' && parseAgua.data.conta.status === 'pago', 'AI read never overwrites what diretoria typed', parseAgua.data);
const parseAnon2 = await fetch(API + '/api/contas/agua/' + cheio + '/comprovante/parse', { method: 'POST' });
ok(parseAnon2.status === 401, 'POST sem sessão cai no guard de login', parseAnon2.status);

const recDel = await req('DELETE', '/api/contas/luz/' + mesConta + '/comprovante', undefined, dirJar);
ok(recDel.status === 200 && recDel.data.has_comprovante === false && recDel.data.comprovante_version === null, 'receipt removal clears the version', recDel);
const recDelAgain = await fetch(API + '/api/contas/luz/' + mesConta + '/comprovante', { headers: { cookie: dirJar.header() } });
ok(recDelAgain.status === 404, 'removed receipt no longer served', { status: recDelAgain.status });

// ---- Notas de bebida: título livre, quantas linhas o mês pedir, mesmo leitor de IA ----
const notaMes = '2026-04';
const notas0 = await req('GET', '/api/contas/notas', undefined, admin);
ok(notas0.status === 200 && Array.isArray(notas0.data) && notas0.data.length >= 2, 'admin reads the free notes list', notas0.status);
ok(notas0.data.every(n => typeof n.titulo === 'string' && n.arquivo_path === undefined && typeof n.has_arquivo === 'boolean'), 'nota rows hide the storage path', notas0.data[0]);
ok(await req('GET', '/api/contas/notas').then(r => r.status) === 401, 'anonymous cannot read notas');
const consNotas = await req('GET', '/api/contas/notas', undefined, consJar);
ok(consNotas.status === 403 && consNotas.data.error === 'forbidden', 'conselho cannot read notas', consNotas.status);

const notaA = uuid(), notaB = uuid(), notaC = uuid();
const crea = await req('POST', '/api/contas/notas', { id: notaA, competencia: notaMes, titulo: 'Cerveja long neck (30 un.)' }, dirJar);
const cremb = await req('POST', '/api/contas/notas', { id: notaB, competencia: notaMes, titulo: 'Refrigerante e água' }, dirJar);
const cretc = await req('POST', '/api/contas/notas', { id: notaC, competencia: notaMes, titulo: 'Gelo e carvão', valor_cents: 4500, data: notaMes + '-09', status: 'atrasado', observacao: 'Atacado da avenida' }, dirJar);
ok(crea.status === 201 && cremb.status === 201 && cretc.status === 201, 'same month accepts several free notes', { a: crea.status, b: cremb.status, c: cretc.status });
ok(crea.data.titulo === 'Cerveja long neck (30 un.)' && crea.data.status === 'pendente' && crea.data.valor_cents === null && crea.data.has_arquivo === false, 'new nota starts blank and pending', crea.data);
ok(cretc.data.valor_cents === 4500 && cretc.data.data === notaMes + '-09' && cretc.data.status === 'atrasado', 'nota keeps the values typed at creation', cretc.data);
const notasMes = (await req('GET', '/api/contas/notas', undefined, admin)).data.filter(n => n.competencia === notaMes);
ok(notasMes.length === 3, 'all three notes listed for the month', notasMes.length);
const replay = await req('POST', '/api/contas/notas', { id: notaA, competencia: notaMes, titulo: 'Cerveja long neck (30 un.)' }, dirJar);
ok(replay.status === 200 && replay.data.id === notaA, 'a retried insert returns the same row', { status: replay.status, id: replay.data.id });

const semTitulo = await req('POST', '/api/contas/notas', { id: uuid(), competencia: notaMes, titulo: '  ' }, admin);
const mesRuim = await req('POST', '/api/contas/notas', { id: uuid(), competencia: '2026-13', titulo: 'Bebida' }, admin);
const dataRuim = await req('POST', '/api/contas/notas', { id: uuid(), competencia: notaMes, titulo: 'Bebida', data: '09/04/2026' }, admin);
const estadoRuim = await req('POST', '/api/contas/notas', { id: uuid(), competencia: notaMes, titulo: 'Bebida', status: 'quitado' }, admin);
const valorRuim = await req('POST', '/api/contas/notas', { id: uuid(), competencia: notaMes, titulo: 'Bebida', valor_cents: 12.5 }, admin);
ok([semTitulo, mesRuim, dataRuim, estadoRuim, valorRuim].every(r => r.status === 400 && r.data.error === 'invalid_input'), 'notas reject bad payloads',
  { semTitulo: semTitulo.status, mesRuim: mesRuim.status, dataRuim: dataRuim.status, estadoRuim: estadoRuim.status, valorRuim: valorRuim.status });

const renomeou = await req('PATCH', '/api/contas/notas/' + notaA, { titulo: 'Cerveja long neck (24 un.)', status: 'pago', valor_cents: 58000 }, dirJar);
const esvaziou = await req('PATCH', '/api/contas/notas/' + notaA, { data: null, observacao: '' }, dirJar);
const patchVazio = await req('PATCH', '/api/contas/notas/' + notaA, { outro: 1 }, admin);
const patchInexistente = await req('PATCH', '/api/contas/notas/' + uuid(), { titulo: 'Órfã' }, admin);
ok(renomeou.status === 200 && renomeou.data.titulo === 'Cerveja long neck (24 un.)' && renomeou.data.status === 'pago' && renomeou.data.valor_cents === 58000, 'nota patch edits only what is sent', renomeou.data);
ok(esvaziou.status === 200 && esvaziou.data.data === null && esvaziou.data.observacao === null, 'nota patch can clear a date and a note', esvaziou.data);
ok(patchVazio.status === 400 && patchInexistente.status === 404, 'empty or unknown nota patch rejected', { vazio: patchVazio.status, ausente: patchInexistente.status });
const notaRuim = await req('PATCH', '/api/contas/notas/nao-e-uuid', { titulo: 'X' }, admin);
ok(notaRuim.status === 404, 'non-uuid nota id never reaches the table', notaRuim.status);
const consPatch = await req('PATCH', '/api/contas/notas/' + notaA, { status: 'isento' }, consJar);
ok(consPatch.status === 403, 'conselho cannot edit a nota', consPatch.status);

const anexo = await req('POST', '/api/contas/notas/' + notaB + '/arquivo', undefined, dirJar);
ok(anexo.status === 201 && typeof anexo.data.signedUrl === 'string', 'nota upload intent signed', anexo.status);
await fetch(BASE + anexo.data.signedUrl, { method: 'PUT', headers: { 'content-type': 'image/jpeg' }, body: JPEG });
const anexoConfirm = await req('POST', '/api/contas/notas/' + notaB + '/arquivo/confirm', undefined, dirJar);
ok(anexoConfirm.status === 200 && anexoConfirm.data.has_arquivo === true && anexoConfirm.data.arquivo_path === undefined && Number.isInteger(anexoConfirm.data.arquivo_version), 'nota confirm sets the file and a version', anexoConfirm.data);
const notaProxy = await fetch(API + '/api/contas/notas/' + notaB + '/arquivo?v=' + anexoConfirm.data.arquivo_version, { headers: { cookie: dirJar.header() } });
const notaBytes = new Uint8Array(await notaProxy.arrayBuffer());
ok(notaProxy.status === 200 && notaProxy.headers.get('content-type') === 'image/jpeg' && String(notaProxy.headers.get('content-disposition')).includes(`filename="nota-${notaB}.jpg"`) && notaBytes.length === JPEG.length, 'nota file served back to the club', { status: notaProxy.status, cd: notaProxy.headers.get('content-disposition'), len: notaBytes.length });
const anonNota = await fetch(API + '/api/contas/notas/' + notaB + '/arquivo');
ok(anonNota.status === 401, 'anonymous cannot fetch the nota file', anonNota.status);
const consNotaGet = await fetch(API + '/api/contas/notas/' + notaB + '/arquivo', { headers: { cookie: consJar.header() } });
ok(consNotaGet.status === 403, 'conselho cannot fetch the nota file', consNotaGet.status);
const semArquivo = await req('POST', '/api/contas/notas/' + notaC + '/arquivo/parse', undefined, admin);
const leituraSemArquivo = await req('POST', '/api/contas/notas/' + notaC + '/arquivo/leitura', undefined, admin);
const notaLeituraGet = await fetch(API + '/api/contas/notas/' + notaB + '/arquivo/leitura', { headers: { cookie: admin.header() } });
const notaLeituraCons = await req('POST', '/api/contas/notas/' + notaB + '/arquivo/leitura', undefined, consJar);
ok(semArquivo.status === 409 && semArquivo.data.error === 'receipt_missing' && leituraSemArquivo.status === 409 && notaLeituraGet.status === 404 && notaLeituraCons.status === 403,
  'nota leitura/parse need the attached file and the contas guard', { parse: semArquivo.status, leitura: leituraSemArquivo.status, get: notaLeituraGet.status, cons: notaLeituraCons.status });

// Anexo de nota aceita imagem e PDF, e recusa o resto; a prévia do PDF segue o mesmo contrato do comprovante.
const notaD = uuid();
await req('POST', '/api/contas/notas', { id: notaD, competencia: notaMes, titulo: 'Suco e salgado do rolê' }, admin);
const lixoIntent = await req('POST', '/api/contas/notas/' + notaD + '/arquivo', undefined, admin);
const lixoUp = await fetch(BASE + lixoIntent.data.signedUrl, { method: 'PUT', headers: { 'content-type': 'text/plain' }, body: 'nao-e-nota' });
const lixoConfirm = await req('POST', '/api/contas/notas/' + notaD + '/arquivo/confirm', undefined, admin);
const lixoGet = await fetch(API + '/api/contas/notas/' + notaD + '/arquivo', { headers: { cookie: admin.header() } });
ok(lixoUp.status === 200 && lixoConfirm.status === 422 && lixoConfirm.data.error === 'invalid_receipt' && lixoGet.status === 404,
  'a nota that is neither image nor pdf is refused at confirm', { confirm: lixoConfirm.status, file: lixoGet.status });
const pdfNotaIntent = await req('POST', '/api/contas/notas/' + notaD + '/arquivo', undefined, admin);
await fetch(BASE + pdfNotaIntent.data.signedUrl, { method: 'PUT', headers: { 'content-type': 'application/pdf' }, body: new TextEncoder().encode('%PDF-1.4 nota de bebidas %%EOF') });
const pdfNotaConfirm = await req('POST', '/api/contas/notas/' + notaD + '/arquivo/confirm', undefined, admin);
const pdfNotaParse = await req('POST', '/api/contas/notas/' + notaD + '/arquivo/parse', undefined, admin);
ok(pdfNotaConfirm.status === 200 && pdfNotaConfirm.data.has_arquivo === true && pdfNotaParse.status === 422 && pdfNotaParse.data.error === 'ai_receipt_unsupported',
  'a PDF nota is stored but the reader refuses it without a preview', { confirm: pdfNotaConfirm.status, parse: pdfNotaParse.status, data: pdfNotaParse.data });
const prevNotaIntent = await req('POST', '/api/contas/notas/' + notaD + '/arquivo/leitura', undefined, admin);
await fetch(BASE + prevNotaIntent.data.signedUrl, { method: 'PUT', headers: { 'content-type': 'image/jpeg' }, body: JPEG });
const prevNotaParse = await req('POST', '/api/contas/notas/' + notaD + '/arquivo/parse', undefined, admin);
ok(prevNotaIntent.status === 201 && prevNotaParse.status === 200 && prevNotaParse.data.nota.valor_cents === 10000 && prevNotaParse.data.nota.status === 'pago',
  'the JPEG preview of a PDF nota goes to the reader', { intent: prevNotaIntent.status, parse: prevNotaParse.status, nota: prevNotaParse.data.nota });
const ruuimPrevIntent = await req('POST', '/api/contas/notas/' + notaD + '/arquivo/leitura', undefined, admin);
await fetch(BASE + ruuimPrevIntent.data.signedUrl, { method: 'PUT', headers: { 'content-type': 'image/jpeg' }, body: new TextEncoder().encode('%PDF-1.4 forjado') });
const ruimPrevParse = await req('POST', '/api/contas/notas/' + notaD + '/arquivo/parse', undefined, admin);
ok(ruimPrevParse.status === 422 && ruimPrevParse.data.error === 'ai_receipt_unsupported', 'a fake nota preview is never sent to the reader', ruimPrevParse.status);

const parseNota = await req('POST', '/api/contas/notas/' + notaB + '/arquivo/parse', undefined, dirJar);
ok(parseNota.status === 200 && parseNota.data.leitura.valor_cents === 10000 && parseNota.data.nota.valor_cents === 10000
  && parseNota.data.nota.data === notaMes + '-01' && parseNota.data.nota.status === 'pago' && String(parseNota.data.nota.observacao).startsWith('Pix de nota'), 'AI read fills an empty nota', parseNota.data);
await ctl('ai-fail');
const failNota = await req('POST', '/api/contas/notas/' + notaB + '/arquivo/parse', undefined, dirJar);
ok(failNota.status === 503 && failNota.data.error === 'ai_service_unavailable', 'a failed nota read answers 503', failNota.status);
const antesCheia = (await req('GET', '/api/contas/notas', undefined, admin)).data.find(n => n.id === notaC);
const parseCheia = await req('POST', '/api/contas/notas/' + notaC + '/arquivo', undefined, admin);
await fetch(BASE + parseCheia.data.signedUrl, { method: 'PUT', headers: { 'content-type': 'image/jpeg' }, body: JPEG });
await req('POST', '/api/contas/notas/' + notaC + '/arquivo/confirm', undefined, admin);
const depoisCheia = await req('POST', '/api/contas/notas/' + notaC + '/arquivo/parse', undefined, admin);
ok(antesCheia.valor_cents === 4500 && depoisCheia.status === 200 && depoisCheia.data.nota.valor_cents === 4500
  && depoisCheia.data.nota.data === notaMes + '-09' && depoisCheia.data.nota.status === 'pago' && depoisCheia.data.nota.observacao === 'Atacado da avenida',
  'a nota read keeps the typed values and only marks it paid', depoisCheia.data);
// Isento continua isento mesmo com um comprovante que diz "pago": a decisão é da diretoria.
await req('PATCH', '/api/contas/notas/' + notaC, { status: 'isento' }, admin);
const parseIsento = await req('POST', '/api/contas/notas/' + notaC + '/arquivo/parse', undefined, admin);
ok(parseIsento.status === 200 && parseIsento.data.nota.status === 'isento', 'an exempt nota is not flipped by the reader', parseIsento.data.nota);
const parseNotaAnon = await req('POST', '/api/contas/notas/' + notaB + '/arquivo/parse');
ok(parseNotaAnon.status === 401, 'anonymous cannot ask for a nota read', parseNotaAnon.status);

const soltaNota = await req('POST', '/api/contas/notas/' + notaC + '/arquivo/parse', undefined, admin);
ok(soltaNota.status === 200, 'nota read works again after the failure', soltaNota.status);
const limpaArquivo = await req('DELETE', '/api/contas/notas/' + notaC + '/arquivo', undefined, dirJar);
ok(limpaArquivo.status === 200 && limpaArquivo.data.has_arquivo === false && limpaArquivo.data.arquivo_version === null, 'nota file removal clears the version', limpaArquivo.data);
const delNota = await req('DELETE', '/api/contas/notas/' + notaA, undefined, dirJar);
const afterDelNota = await req('GET', '/api/contas/notas', undefined, admin);
ok(delNota.status === 200 && !afterDelNota.data.some(n => n.id === notaA), 'deleting a nota removes the row', afterDelNota.data.length);
const delNotaAgain = await req('DELETE', '/api/contas/notas/' + notaA, undefined, admin);
const notaFileGone = await fetch(API + '/api/contas/notas/' + notaA + '/arquivo', { headers: { cookie: admin.header() } });
ok(delNotaAgain.status === 404 && notaFileGone.status === 404, 'a deleted nota is gone from rows and files', { del: delNotaAgain.status, file: notaFileGone.status });
await req('DELETE', '/api/contas/notas/' + notaB, undefined, admin);
await req('DELETE', '/api/contas/notas/' + notaC, undefined, admin);
const delNotaD = await req('DELETE', '/api/contas/notas/' + notaD, undefined, admin);
ok(delNotaD.status === 200, 'deleting a nota with a file answers 200', delNotaD.status);
const contasDepois = await req('GET', '/api/contas', undefined, admin);
ok(contasDepois.status === 200 && contasDepois.data.length >= 4, 'fixed contas untouched by the notas tests', contasDepois.data.length);

await req('DELETE', '/api/users/' + consUserId, undefined, admin);
await req('DELETE', '/api/members/' + consMemberId, undefined, admin);
await req('DELETE', '/api/users/' + dirUserId, undefined, admin);
const delDirMember = await req('DELETE', '/api/members/' + dirMemberId, undefined, admin);
ok(delDirMember.status === 200, 'delete diretoria test member', delDirMember.status);
const dirMemberRows = await req('GET', '/api/contas', undefined, admin);
ok(dirMemberRows.status === 200, 'contas still readable after cleanup', dirMemberRows.status);

sec('estoque do clube: todos leem, diretoria e conselho cadastram');
const estoque0 = await req('GET', '/api/estoque', undefined, admin);
ok(estoque0.status === 200 && Array.isArray(estoque0.data) && estoque0.data.length >= 10, 'admin reads the stock list', estoque0.status);
ok(estoque0.data.every(i => Number.isInteger(i.quantidade) && typeof i.produto === 'string'), 'stock rows carry produto + integer quantidade');
ok(estoque0.data.every((i, k, arr) => k === 0 || arr[k - 1].produto.localeCompare(i.produto, 'pt-BR') <= 0), 'stock list comes sorted by produto');
const estoqueAnon = await req('GET', '/api/estoque');
ok(estoqueAnon.status === 401, 'anonymous cannot read the stock', estoqueAnon.status);

const popMemberId = uuid(), popUserId = uuid();
await req('POST', '/api/members', { id: popMemberId, name: 'Teste Estoque Membro', patch: 'FULL PATCH' }, admin);
const popCreated = await req('POST', '/api/users', { id: popUserId, name: 'Teste Estoque Membro', member_id: popMemberId }, admin);
const popJar = jar();
await req('POST', '/api/auth/accept-invite', { token: popCreated.data.invite_token, email: 'estoquepop@carniceiros.mc', password: 'SenhaPop123' }, popJar);
const popMe = await req('GET', '/api/me', undefined, popJar);
ok(popMe.data.can_estoque === false && popMe.data.can_contas === false, 'plain member has no stock write rights', popMe.data);
const popRead = await req('GET', '/api/estoque', undefined, popJar);
ok(popRead.status === 200 && popRead.data.length === estoque0.data.length, 'plain member reads the whole stock', { status: popRead.status, len: popRead.data?.length });
const popCreate = await req('POST', '/api/estoque', { id: uuid(), produto: 'Copo do povo', quantidade: 5 }, popJar);
ok(popCreate.status === 403 && popCreate.data.error === 'forbidden', 'plain member cannot register a product', popCreate.status);
const alvoZerado = estoque0.data.find(i => i.quantidade === 0) ?? estoque0.data[0];
const popPatch = await req('PATCH', '/api/estoque/' + alvoZerado.id, { quantidade: 99 }, popJar);
ok(popPatch.status === 403, 'plain member cannot edit quantities', popPatch.status);
const popDelete = await req('DELETE', '/api/estoque/' + alvoZerado.id, undefined, popJar);
ok(popDelete.status === 403, 'plain member cannot remove items', popDelete.status);

const stoMemberId = uuid(), stoUserId = uuid();
await req('POST', '/api/members', { id: stoMemberId, name: 'Teste Conselho Estoque', cargo: 'CONSELHO', funcao: 'ESTOQUE', patch: 'FULL PATCH' }, admin);
const stoCreated = await req('POST', '/api/users', { id: stoUserId, name: 'Teste Conselho Estoque', member_id: stoMemberId }, admin);
const stoJar = jar();
await req('POST', '/api/auth/accept-invite', { token: stoCreated.data.invite_token, email: 'conselhoestoque@carniceiros.mc', password: 'SenhaSto123' }, stoJar);
const stoMe = await req('GET', '/api/me', undefined, stoJar);
ok(stoMe.data.can_estoque === true && stoMe.data.can_contas === false, 'CONSELHO/ESTOQUE can stock but not contas', stoMe.data);

const itemNovo = uuid();
const estCreate = await req('POST', '/api/estoque', { id: itemNovo, produto: '  Fita  de   cetim preta  ', quantidade: 7 }, stoJar);
ok(estCreate.status === 201 && estCreate.data.id === itemNovo && estCreate.data.produto === 'Fita de cetim preta' && estCreate.data.quantidade === 7, 'conselho registers a product (name trimmed, repeated spaces collapsed)', estCreate);
const estAgain = await req('POST', '/api/estoque', { id: itemNovo, produto: 'Fita de cetim preta', quantidade: 7 }, stoJar);
ok(estAgain.status === 200 && estAgain.data.id === itemNovo, 'same idempotency key does not duplicate the row', estAgain.status);
const estDup = await req('POST', '/api/estoque', { id: uuid(), produto: 'fita de  CETIM   PRETA', quantidade: 3 }, stoJar);
ok(estDup.status === 200 && estDup.data.duplicate === true && estDup.data.id === itemNovo, 'homonymous product is reported as duplicate, not inserted', estDup);
const estList = await req('GET', '/api/estoque', undefined, stoJar);
const normNome = s => String(s).trim().toLowerCase().replace(/\s+/g, ' ');
ok(estList.data.filter(i => normNome(i.produto) === 'fita de cetim preta').length === 1, 'stock keeps a single row per product', estList.data.length);

const estPatchQtd = await req('PATCH', '/api/estoque/' + itemNovo, { quantidade: 12 }, stoJar);
ok(estPatchQtd.status === 200 && estPatchQtd.data.quantidade === 12 && estPatchQtd.data.produto === 'Fita de cetim preta', 'quantity update', estPatchQtd);
const estPatchZero = await req('PATCH', '/api/estoque/' + itemNovo, { quantidade: 0 }, stoJar);
ok(estPatchZero.status === 200 && estPatchZero.data.quantidade === 0, 'zero is a valid stock quantity', estPatchZero);
const estRename = await req('PATCH', '/api/estoque/' + itemNovo, { produto: 'Fita de cetim (preta)' }, stoJar);
ok(estRename.status === 200 && estRename.data.produto === 'Fita de cetim (preta)', 'product can be renamed', estRename);
for (const qtd of [-1, 1.5, 'muita', 1_000_001, null]) {
  const bad = await req('PATCH', '/api/estoque/' + itemNovo, { quantidade: qtd }, stoJar);
  ok(bad.status === 400 && bad.data.error === 'invalid_input', `quantidade ${JSON.stringify(qtd)} rejected`, bad.status);
}
const badCreate = await req('POST', '/api/estoque', { id: uuid(), produto: 'Sem quantidade', quantidade: -2 }, stoJar);
ok(badCreate.status === 400, 'invalid quantity on create 400', badCreate.status);
const blankCreate = await req('POST', '/api/estoque', { id: uuid(), produto: '   ', quantidade: 1 }, stoJar);
ok(blankCreate.status === 400, 'blank product name 400', blankCreate.status);
const dupRename = await req('PATCH', '/api/estoque/' + itemNovo, { produto: alvoZerado.produto }, stoJar);
ok(dupRename.status === 409 && dupRename.data.error === 'duplicate_produto', 'renaming onto an existing product 409', dupRename);
const emptyPatch = await req('PATCH', '/api/estoque/' + itemNovo, {}, stoJar);
ok(emptyPatch.status === 400, 'patch without fields 400', emptyPatch.status);
const ghostPatch = await req('PATCH', '/api/estoque/' + uuid(), { quantidade: 4 }, admin);
ok(ghostPatch.status === 404, 'unknown stock row 404', ghostPatch.status);
const popGhost = await req('PATCH', '/api/estoque/' + itemNovo, { quantidade: 4 }, popJar);
ok(popGhost.status === 403, 'guard runs before the row lookup', popGhost.status);

const estDel = await req('DELETE', '/api/estoque/' + itemNovo, undefined, stoJar);
const estAfterDel = await req('GET', '/api/estoque', undefined, admin);
ok(estDel.status === 200 && estDel.data.removed === true && !estAfterDel.data.some(i => i.id === itemNovo), 'conselho removes the item', { del: estDel.status, len: estAfterDel.data?.length });
const popDel = await req('DELETE', '/api/estoque/' + alvoZerado.id, undefined, popJar);
ok(popDel.status === 403, 'plain member still cannot delete an existing item', popDel.status);
const fixtureIntact = await req('GET', '/api/estoque', undefined, admin);
ok(fixtureIntact.data.length === estoque0.data.length, 'fixture stock untouched by the permission tests', fixtureIntact.data.length);

await req('DELETE', '/api/users/' + popUserId, undefined, admin);
await req('DELETE', '/api/members/' + popMemberId, undefined, admin);
await req('DELETE', '/api/users/' + stoUserId, undefined, admin);
const stoMemberDel = await req('DELETE', '/api/members/' + stoMemberId, undefined, admin);
ok(stoMemberDel.status === 200, 'stock test members removed', stoMemberDel.status);

sec('perfil próprio: nome, e-mail e foto por usuário');
const p0 = await req('GET', '/api/me', undefined, admin);
ok(p0.status === 200 && p0.data.has_photo === false && p0.data.photo_version === null, 'perfil começa sem foto', p0.data);
const pEmpty = await req('PATCH', '/api/me', {}, admin);
ok(pEmpty.status === 400 && pEmpty.data.error === 'invalid_input', 'PATCH sem campo 400', pEmpty);
const pBlank = await req('PATCH', '/api/me', { name: '   ' }, admin);
ok(pBlank.status === 400, 'nome em branco 400', pBlank);
const pBad = await req('PATCH', '/api/me', { email: 'nao-e-email' }, admin);
ok(pBad.status === 400 && pBad.data.error === 'invalid_email', 'e-mail inválido 400', pBad);
const pTaken = await req('PATCH', '/api/me', { email: 'rsvp@carniceiros.mc' }, admin);
ok(pTaken.status === 409 && pTaken.data.error === 'email_taken', 'e-mail de outro usuário 409', pTaken);
const pRename = await req('PATCH', '/api/me', { name: '  BOB  ', email: 'Bob@Carniceiros.MC' }, admin);
ok(pRename.status === 200 && pRename.data.name === 'BOB' && pRename.data.email === 'bob@carniceiros.mc', 'PATCH apara o nome e minúscula o e-mail', pRename.data);
const pUsurp = await req('PATCH', '/api/me', { name: 'USURPADOR' }, rsvpMember);
ok(pUsurp.status === 200 && pUsurp.data.name === 'USURPADOR' && pUsurp.data.level === 'membro', 'membro edita o próprio nome', pUsurp);
const pAdminStill = await req('GET', '/api/me', undefined, admin);
ok(pAdminStill.data.name === 'BOB' && pAdminStill.data.level === 'admin', 'edição do membro não toca o admin', pAdminStill.data);
await req('PATCH', '/api/me', { name: linkMember.name }, rsvpMember);

const pBadIntent = await req('POST', '/api/me/photo', undefined, admin);
ok(pBadIntent.status === 201 && pBadIntent.data.signedUrl, 'intent de foto + signedUrl', pBadIntent.data);
await fetch(BASE + pBadIntent.data.signedUrl, { method: 'PUT', headers: { 'content-type': 'text/plain' }, body: 'isso nao e imagem' });
const pBadConfirm = await req('POST', '/api/me/photo/confirm', undefined, admin);
ok(pBadConfirm.status === 422 && pBadConfirm.data.error === 'invalid_upload', 'confirm rejeita o que não é imagem', pBadConfirm);
const pNoPhoto = await req('GET', '/api/me/photo', undefined, admin);
ok(pNoPhoto.status === 404, 'sem foto confirmada a leitura dá 404', pNoPhoto);
const pIntent = await req('POST', '/api/me/photo', undefined, admin);
const pPut = await fetch(BASE + pIntent.data.signedUrl, { method: 'PUT', headers: { 'content-type': 'image/jpeg' }, body: JPEG });
ok(pPut.status === 200, 'upload PUT da foto', { status: pPut.status });
const pConfirm = await req('POST', '/api/me/photo/confirm', undefined, admin);
ok(pConfirm.status === 200 && pConfirm.data.has_photo === true && pConfirm.data.photo_version, 'confirm grava a foto', pConfirm.data);
const pMePhoto = await req('GET', '/api/me', undefined, admin);
ok(pMePhoto.data.has_photo === true && pMePhoto.data.photo_version === pConfirm.data.photo_version, '/api/me expõe foto e versão', pMePhoto.data);
const pGet = await fetch(BASE + '/functions/v1/app/api/me/photo?v=' + pConfirm.data.photo_version, { headers: { cookie: admin.header() } });
const pBytes = new Uint8Array(await pGet.arrayBuffer());
ok(pGet.status === 200 && pGet.headers.get('content-type') === 'image/jpeg' && pBytes.length === JPEG.length, 'GET devolve os bytes da foto', { status: pGet.status, len: pBytes.length });
const pAnon = await fetch(BASE + '/functions/v1/app/api/me/photo');
ok(pAnon.status === 401, 'foto exige sessão', { status: pAnon.status });
const pOtherPhoto = await req('GET', '/api/me/photo', undefined, rsvpMember);
ok(pOtherPhoto.status === 404, 'cada usuário vê só a própria foto', pOtherPhoto);
const pOrphanIntent = await req('POST', '/api/me/photo', undefined, rsvpMember);
const pOrphan = await req('POST', '/api/me/photo/confirm', undefined, rsvpMember);
ok(pOrphanIntent.status === 201 && pOrphan.status === 409 && pOrphan.data.error === 'upload_pending', 'confirm sem upload 409', pOrphan);
const pIntent2 = await req('POST', '/api/me/photo', undefined, admin);
const pPut2 = await fetch(BASE + pIntent2.data.signedUrl, { method: 'PUT', headers: { 'content-type': 'image/jpeg' }, body: JPEG });
ok(pPut2.status === 200, 'trocar a foto reenvia ao mesmo objeto', { status: pPut2.status });
const pConfirm2 = await req('POST', '/api/me/photo/confirm', undefined, admin);
ok(pConfirm2.status === 200 && pConfirm2.data.photo_version >= pConfirm.data.photo_version, 'novo confirm substitui a foto', pConfirm2.data);
const pDel = await req('DELETE', '/api/me/photo', undefined, admin);
ok(pDel.status === 200 && pDel.data.has_photo === false, 'DELETE remove a foto', pDel);
const pGone = await req('GET', '/api/me/photo', undefined, admin);
ok(pGone.status === 404, 'a foto some depois do delete', pGone);
const pLevel = await req('PATCH', '/api/me', { level: 'admin' }, rsvpMember);
ok(pLevel.status === 400 && pLevel.data.error === 'invalid_input', 'PATCH com apenas level é rejeitado', pLevel);
const pSelfLevel = await req('GET', '/api/me', undefined, rsvpMember);
ok(pSelfLevel.status === 200 && pSelfLevel.data.member_id === linkMember.id, 'sessão do membro vinculado segue válida', pSelfLevel.data);
ok(pSelfLevel.data.level === 'membro', 'membro não se promoveu', pSelfLevel.data);

sec('fotos do clube nas listas: usuários, membros e mensalidades');
const adminId = p0.data.id;
const upIntent = await req('POST', '/api/me/photo', undefined, admin);
await fetch(BASE + upIntent.data.signedUrl, { method: 'PUT', headers: { 'content-type': 'image/jpeg' }, body: JPEG });
const upConfirm = await req('POST', '/api/me/photo/confirm', undefined, admin);
ok(upConfirm.status === 200 && upConfirm.data.photo_version, 'admin reenvia a própria foto', upConfirm.data);
const usersWithPhoto = await req('GET', '/api/users', undefined, admin);
const adminRow = usersWithPhoto.data.find(u => u.id === adminId);
ok(usersWithPhoto.status === 200 && adminRow.has_photo === true && adminRow.photo_version === upConfirm.data.photo_version, '/api/users traz foto e versão de cada conta', adminRow);
ok(usersWithPhoto.data.every(u => !('photo_path' in u) && !('updated_at' in u)), '/api/users não vaza o caminho do objeto', Object.keys(adminRow ?? {}));
const peekAdmin = await fetch(BASE + `/functions/v1/app/api/users/${adminId}/photo?v=${upConfirm.data.photo_version}`, { headers: { cookie: lead.header() } });
const peekAdminBytes = new Uint8Array(await peekAdmin.arrayBuffer());
ok(peekAdmin.status === 200 && peekAdmin.headers.get('content-type') === 'image/jpeg' && peekAdminBytes.length === JPEG.length, 'membro vê a foto de outro do mesmo clube', { status: peekAdmin.status, len: peekAdminBytes.length });
const peekDeniedList = await req('GET', '/api/users', undefined, lead);
ok(peekDeniedList.status === 403 && peekDeniedList.data.error === 'forbidden', 'ver foto alheia não libera a lista de contas', peekDeniedList);
const peekAnon = await fetch(BASE + `/functions/v1/app/api/users/${adminId}/photo`);
ok(peekAnon.status === 401, 'foto alheia exige sessão', { status: peekAnon.status });
const peekGhost = await fetch(BASE + `/functions/v1/app/api/users/${uuid()}/photo`, { headers: { cookie: admin.header() } });
ok(peekGhost.status === 404, 'id de conta inexistente dá 404', { status: peekGhost.status });
const peekGarbage = await fetch(BASE + '/functions/v1/app/api/users/tudo-bem/photo', { headers: { cookie: admin.header() } });
ok(peekGarbage.status === 404, 'id fora do formato dá 404', { status: peekGarbage.status });
const memberIntent = await req('POST', '/api/me/photo', undefined, rsvpMember);
await fetch(BASE + memberIntent.data.signedUrl, { method: 'PUT', headers: { 'content-type': 'image/jpeg' }, body: JPEG });
const memberConfirm = await req('POST', '/api/me/photo/confirm', undefined, rsvpMember);
ok(memberConfirm.status === 200, 'membro vinculado sobe a própria foto', memberConfirm.data);
const membersAsPeer = await req('GET', '/api/members', undefined, lead);
const linkedRow = membersAsPeer.data.find(m => m.id === linkMember.id);
const plainMemberRow = membersAsPeer.data.find(m => m.id === otherMember.id);
ok(membersAsPeer.status === 200 && linkedRow.photo_version === memberConfirm.data.photo_version, '/api/members traz a versão da conta vinculada (mesmo para leitura)', linkedRow);
ok(plainMemberRow.photo_version === null, 'membro sem foto vem com versão nula', plainMemberRow);
const memberPhotoPeer = await fetch(BASE + `/functions/v1/app/api/members/${linkMember.id}/photo`, { headers: { cookie: lead.header() } });
const memberPhotoBytes = new Uint8Array(await memberPhotoPeer.arrayBuffer());
ok(memberPhotoPeer.status === 200 && memberPhotoBytes.length === JPEG.length, 'foto pela rota de membro', { status: memberPhotoPeer.status, len: memberPhotoBytes.length });
const memberPhotoEmpty = await fetch(BASE + `/functions/v1/app/api/members/${otherMember.id}/photo`, { headers: { cookie: admin.header() } });
ok(memberPhotoEmpty.status === 404, 'membro sem foto dá 404', { status: memberPhotoEmpty.status });
const memberPhotoUnknown = await fetch(BASE + `/functions/v1/app/api/members/${uuid()}/photo`, { headers: { cookie: admin.header() } });
ok(memberPhotoUnknown.status === 404, 'membro desconhecido dá 404', { status: memberPhotoUnknown.status });
const unlink = await req('DELETE', '/api/users/' + rsvpUserId, undefined, admin);
const memberAfterUnlink = await fetch(BASE + `/functions/v1/app/api/members/${linkMember.id}/photo`, { headers: { cookie: admin.header() } });
const membersAfterUnlink = await req('GET', '/api/members', undefined, admin);
ok(unlink.status === 200 && memberAfterUnlink.status === 404 && membersAfterUnlink.data.find(m => m.id === linkMember.id).photo_version === null, 'excluir a conta apaga a foto guardada', { unlink: unlink.status, photo: memberAfterUnlink.status });
const dropAdminPhoto = await req('DELETE', '/api/me/photo', undefined, admin);
const usersAfterDrop = await req('GET', '/api/users', undefined, admin);
ok(dropAdminPhoto.status === 200 && usersAfterDrop.data.find(u => u.id === adminId).photo_version === null, 'remover a foto zera a versão na lista', usersAfterDrop.data.find(u => u.id === adminId));

sec('cleanup RSVP + invite test data');
await req('DELETE', '/api/users/' + realUserId, undefined, admin);
await req('DELETE', '/api/users/' + chamadaUserId, undefined, admin);
for (const evId of [lockEvId, soonEvId, pastEvId]) await req('DELETE', '/api/events/' + evId, undefined, admin);
await req('DELETE', '/api/members/' + realMemberId, undefined, admin);
await req('DELETE', '/api/members/' + chamadaMemberId, undefined, admin);
await req('DELETE', '/api/users/' + rsvpUserId, undefined, admin);
await req('DELETE', '/api/users/' + invUserId, undefined, admin);
await req('DELETE', '/api/users/' + leadUserId, undefined, admin);
await req('DELETE', '/api/flyers/' + leadFlyer.data.id, undefined, admin);
const leadEvDel = await req('DELETE', '/api/events/' + leadEvId, undefined, admin);
ok(leadEvDel.status === 200, 'delete leadership test event', leadEvDel);
await req('DELETE', '/api/members/' + leadMemberId, undefined, admin);
const rsvpEvDel = await req('DELETE', '/api/events/' + rsvpEvId, undefined, admin);
ok(rsvpEvDel.status === 200, 'delete RSVP event cascades', rsvpEvDel);
await req('DELETE', '/api/members/' + invMemberId, undefined, admin);
const rsvpGone = await req('GET', '/api/rsvp', undefined, admin);
ok(rsvpGone.status === 200 && !rsvpGone.data.some(r => r.event_id === rsvpEvId), 'rsvp rows cascaded on event delete', rsvpGone.data);
const sumAfter = await req('GET', '/api/summary', undefined, admin);
ok(sumAfter.status === 200 && sumAfter.data.activeMembers === 18, 'baseline restored after RSVP/invite tests', sumAfter.data);
const usersFinal = await req('GET', '/api/users', undefined, admin);
ok(usersFinal.data.length === 1, 'only admin remains after cleanup', usersFinal.data?.map(u => u.name));

sec('APK: sessão por token do aparelho + CORS nativo');
const apkLogin = await req('POST', '/api/auth/login', { email: BOB.email, password: BOB.password, client: 'apk' });
const apkToken = apkLogin.data?.token;
ok(apkLogin.status === 200 && /^[A-Za-z0-9_-]{43}$/.test(apkToken ?? '') && apkLogin.data.level === 'admin', 'login client=apk devolve token no corpo', apkLogin);
ok(!apkLogin.data.token || Date.parse(apkLogin.data.expires_at) > Date.now() + 29 * 86400_000, 'sessão de aparelho dura ~30 dias', apkLogin.data?.expires_at);
const apkNoCookie = await fetch(API + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: BOB.email, password: BOB.password, client: 'apk' }) });
ok(!apkNoCookie.headers.get('set-cookie'), 'sessão de aparelho não grava cookie', apkNoCookie.headers.get('set-cookie'));
await apkNoCookie.body?.cancel();
const apkMe = await fetch(API + '/api/me', { headers: { authorization: `Bearer ${apkToken}` } });
const apkMeBody = await apkMe.json().catch(() => null);
ok(apkMe.status === 200 && apkMeBody.email === BOB.email, 'Bearer /api/me 200', { status: apkMe.status, body: apkMeBody });
const apkMembers = await fetch(API + '/api/members', { headers: { authorization: `Bearer ${apkToken}` } });
ok(apkMembers.status === 200 && Array.isArray(await apkMembers.json()), 'Bearer lista membros 200', apkMembers.status);
const apkWrite = await fetch(API + '/api/events', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${apkToken}` }, body: JSON.stringify({ id: uuid(), title: 'Evento do APK', kind: 'Outro', event_date: '2099-01-05' }) });
const apkEvent = await apkWrite.json().catch(() => null);
ok(apkWrite.status === 201 || apkWrite.status === 200, 'escrita de admin via Bearer passa o guard', { status: apkWrite.status, body: apkEvent });
if (apkEvent?.id) await fetch(API + '/api/events/' + apkEvent.id, { method: 'DELETE', headers: { authorization: `Bearer ${apkToken}` } });
const relOld = await fetch(API + '/api/app/version?build=1600000000', { headers: { authorization: `Bearer ${apkToken}` } });
const relOldBody = await relOld.json().catch(() => null);
ok(relOld.status === 200 && relOldBody.available === true && relOldBody.build === 1700000000 && (relOldBody.download?.signedUrl ?? '').startsWith('/storage/v1/'), 'pacote mais novo é oferecido com URL assinada', relOldBody);
const relNew = await fetch(API + '/api/app/version?build=1700000000', { headers: { authorization: `Bearer ${apkToken}` } });
const relNewBody = await relNew.json().catch(() => null);
ok(relNew.status === 200 && relNewBody.available === false, 'bundle atualizado não oferece nada', relNewBody);
const relAnon = await fetch(API + '/api/app/version?build=1600000000');
ok(relAnon.status === 401, 'manifesto do pacote exige sessão', relAnon.status);
const relList = await fetch(API + '/api/app/releases', { headers: { authorization: `Bearer ${apkToken}` } });
const relListBody = await relList.json().catch(() => null);
ok(relList.status === 200 && Array.isArray(relListBody) && relListBody[0].build === 1700000000, 'admin lista os pacotes publicados', relListBody?.length);
const relZip = await fetch(BASE + relOldBody.download.signedUrl);
ok(relZip.status === 200 && (relZip.headers.get('content-type') || '').includes('zip'), 'URL assinada entrega o zip do bundle', { status: relZip.status, type: relZip.headers.get('content-type') });
await relZip.body?.cancel();
// ---- Botão "Baixar o app" da tela Instalar: o instalador que o CI publica ----
const apkInstAnon = await req('GET', '/api/app/apk');
ok(apkInstAnon.status === 401, 'instalador do APK exige sessão', { status: apkInstAnon.status, body: apkInstAnon.data });
const instMemberId = uuid(), instUserId = uuid();
await req('POST', '/api/members', { id: instMemberId, name: 'Teste Instalador', patch: 'FULL PATCH' }, admin);
const instCriado = await req('POST', '/api/users', { id: instUserId, name: 'Teste Instalador', member_id: instMemberId }, admin);
const instJar = jar();
await req('POST', '/api/auth/accept-invite', { token: instCriado.data.invite_token, email: 'instalador@carniceiros.mc', password: 'SenhaInst123' }, instJar);
const apkInst = await req('GET', '/api/app/apk', undefined, instJar);
ok(apkInst.status === 200 && apkInst.data.available === true && /^https:\/\/github\.com\/.+\.apk$/.test(String(apkInst.data.url)) && apkInst.data.size_bytes > 0 && !!apkInst.data.version_name, 'membro comum recebe o instalador publicado', { status: apkInst.status, body: apkInst.data });
const apkInstBearer = await fetch(API + '/api/app/apk', { headers: { authorization: `Bearer ${apkToken}` } });
const apkInstBearerBody = await apkInstBearer.json().catch(() => null);
ok(apkInstBearer.status === 200 && apkInstBearerBody.url === apkInst.data.url, 'o próprio APK (Bearer) lê a mesma versão', { status: apkInstBearer.status, body: apkInstBearerBody });
await ctl('apk-fail');
const apkInstFail = await req('GET', '/api/app/apk', undefined, instJar);
ok(apkInstFail.status === 503 && apkInstFail.data?.error === 'apk_unavailable', 'sem resposta do repositório o instalador falha fechado', { status: apkInstFail.status, body: apkInstFail.data });
const junkBearer = await fetch(API + '/api/me', { headers: { authorization: 'Bearer nao-sou-token' } });
const junkBody = await junkBearer.json().catch(() => null);
ok(junkBearer.status === 401 && junkBody?.error === 'login_required', 'Authorization alheio é ignorado → 401 login_required', { status: junkBearer.status, body: junkBody });
const webLogin = await fetch(API + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: BOB.email, password: BOB.password }) });
ok(webLogin.status === 200 && !!webLogin.headers.get('set-cookie') && !webLogin.data?.token, 'login web continua com cookie e sem token', webLogin.headers.get('set-cookie'));
await webLogin.body?.cancel();
const nativeCors = await fetch(API + '/api/health', { headers: { origin: 'https://localhost' } });
ok(nativeCors.headers.get('access-control-allow-origin') === 'https://localhost' && nativeCors.headers.get('access-control-allow-credentials') === 'true', 'CORS liberado para a origem do WebView', [...nativeCors.headers]);
const foreignCors = await fetch(API + '/api/health', { headers: { origin: 'https://exemplo-hostil.test' } });
ok(!foreignCors.headers.get('access-control-allow-origin'), 'CORS não liberado para origem desconhecida', foreignCors.headers.get('access-control-allow-origin'));
const preflight = await fetch(API + '/api/me', { method: 'OPTIONS', headers: { origin: 'https://localhost', 'access-control-request-method': 'POST' } });
ok(preflight.status === 204 && (preflight.headers.get('access-control-allow-headers') || '').includes('authorization'), 'preflight nativo responde 204 com authorization', preflight.status);
const preflightBad = await fetch(API + '/api/me', { method: 'OPTIONS', headers: { origin: 'https://exemplo-hostil.test', 'access-control-request-method': 'POST' } });
ok(preflightBad.status === 403, 'preflight de origem estranha 403', preflightBad.status);
await preflightBad.body?.cancel();
const apkLogout = await fetch(API + '/api/auth/logout', { method: 'POST', headers: { authorization: `Bearer ${apkToken}` } });
ok(apkLogout.status === 200, 'logout via Bearer 200', apkLogout.status);
await apkLogout.body?.cancel();
const afterRevoke = await fetch(API + '/api/me', { headers: { authorization: `Bearer ${apkToken}` } });
ok(afterRevoke.status === 401, 'token revogado após logout', afterRevoke.status);
await afterRevoke.body?.cancel();

sec('lembretes por WhatsApp + logs (só admin)');
await ctl('reset-limiter');
// membro com telefone para o lembrete sair; membro sem telefone testa o caminho 'sem_telefone'.
const remMemberId = uuid(), remUserId = uuid(), noPhoneId = uuid();
await req('POST', '/api/members', { id: remMemberId, name: 'Lembrete Com Tel', patch: 'FULL PATCH', phone: '41 99999-1234' }, admin);
await req('POST', '/api/members', { id: noPhoneId, name: 'Lembrete Sem Tel', patch: 'FULL PATCH' }, admin);
const remCreated = await req('POST', '/api/users', { id: remUserId, name: 'Lembrete Com Tel', member_id: remMemberId }, admin);
const remJar = jar();
await req('POST', '/api/auth/accept-invite', { token: remCreated.data.invite_token, email: 'lembrete@carniceiros.mc', password: 'SenhaLem123' }, remJar);

// Só o admin cria e consulta.
const remListAnon = await req('GET', '/api/admin/reminders');
ok(remListAnon.status === 401, 'lembretes exigem sessão', remListAnon.status);
const remListMember = await req('GET', '/api/admin/reminders', undefined, remJar);
ok(remListMember.status === 403 && remListMember.data.error === 'forbidden', 'membro comum não vê lembretes', remListMember.status);
const remPostMember = await req('POST', '/api/admin/reminders', { member_id: remMemberId, subject: 'x', message: 'y', scheduled_at: new Date(Date.now() + 3600_000).toISOString() }, remJar);
ok(remPostMember.status === 403, 'membro comum não agenda lembrete', remPostMember.status);

// Validação do payload.
const remNoMember = await req('POST', '/api/admin/reminders', { member_id: uuid(), subject: 'a', message: 'b', scheduled_at: new Date(Date.now() + 3600_000).toISOString() }, admin);
ok(remNoMember.status === 404 && remNoMember.data.error === 'member_not_found', 'lembrete de membro inexistente 404', remNoMember.status);
const remNoSubject = await req('POST', '/api/admin/reminders', { member_id: remMemberId, subject: '  ', message: 'b', scheduled_at: new Date(Date.now() + 3600_000).toISOString() }, admin);
ok(remNoSubject.status === 400 && remNoSubject.data.error === 'missing_subject', 'assunto vazio 400', remNoSubject.status);
const remBadDate = await req('POST', '/api/admin/reminders', { member_id: remMemberId, subject: 'a', message: 'b', scheduled_at: 'não-data' }, admin);
ok(remBadDate.status === 400 && remBadDate.data.error === 'invalid_date', 'data inválida 400', remBadDate.status);

// Lembrete futuro fica pendente.
const futRem = await req('POST', '/api/admin/reminders', { member_id: remMemberId, subject: 'Mensalidade', message: 'Não esquece de pagar.', scheduled_at: new Date(Date.now() + 3600_000).toISOString() }, admin);
ok(futRem.status === 201 && futRem.data.id, 'admin agenda um lembrete futuro', futRem);
const remListAdmin = await req('GET', '/api/admin/reminders', undefined, admin);
const futRow = remListAdmin.data.find(r => r.id === futRem.data.id);
ok(remListAdmin.status === 200 && futRow && futRow.status === 'pending' && futRow.phone === '5541999991234' && futRow.member_name === 'Lembrete Com Tel', 'lembrete futuro pendente, telefone normalizado do membro', futRow);

// Cancelar pendente; um lembrete enviado não pode ser "desagendado".
const remDel = await req('DELETE', '/api/admin/reminders/' + futRem.data.id, undefined, admin);
const remDelAgain = await req('DELETE', '/api/admin/reminders/' + futRem.data.id, undefined, admin);
ok(remDel.status === 200 && remDelAgain.status === 404, 'admin cancela o lembrete pendente', { del: remDel.status, again: remDelAgain.status });

// Tick: lembrete vencido deixa de ser pendente (sem WhatsApp no local → falha segura, nunca trava a resposta).
const dueRem = await req('POST', '/api/admin/reminders', { member_id: remMemberId, subject: 'Vencido', message: 'Já devia ter ido.', scheduled_at: new Date(Date.now() - 60_000).toISOString() }, admin);
const dueNoPhone = await req('POST', '/api/admin/reminders', { member_id: noPhoneId, subject: 'Sem tel', message: 'oi', scheduled_at: new Date(Date.now() - 60_000).toISOString() }, admin);
const afterTick = await req('GET', '/api/admin/reminders', undefined, admin);
const dueRow = afterTick.data.find(r => r.id === dueRem.data.id);
const noPhoneRow = afterTick.data.find(r => r.id === dueNoPhone.data.id);
ok(dueRow && dueRow.status === 'failed' && !['pending'].includes(dueRow.status), 'lembrete vencido é processado pelo tick (falha segura no local)', dueRow);
ok(noPhoneRow && noPhoneRow.status === 'failed' && noPhoneRow.error === 'sem_telefone', 'vencido sem telefone marca sem_telefone', noPhoneRow);
// Só pendente pode ser removido: um já processado vira 409.
const remDelSent = await req('DELETE', '/api/admin/reminders/' + dueRem.data.id, undefined, admin);
ok(remDelSent.status === 409 && remDelSent.data.error === 'already_sent', 'não se cancela um lembrete já processado', remDelSent.status);
await req('DELETE', '/api/admin/reminders/' + dueNoPhone.data.id, undefined, admin).catch(() => {});

// Logs de auditoria capturam o lembrete criado (ação só existe porque a trilha foi instrumentada).
const auditRes = await req('GET', '/api/admin/audit?limit=200', undefined, admin);
ok(auditRes.status === 200 && Array.isArray(auditRes.data.items) && typeof auditRes.data.has_more === 'boolean', 'admin lê a auditoria', { status: auditRes.status, keys: Object.keys(auditRes.data ?? {}) });
ok(auditRes.data.items.some(e => e.action === 'reminder_create'), 'auditoria registra reminder_create', auditRes.data.items.slice(0, 5).map(e => e.action));
const auditMember = await req('GET', '/api/admin/audit', undefined, remJar);
ok(auditMember.status === 403, 'membro comum não lê a auditoria', auditMember.status);
const secRes = await req('GET', '/api/admin/security?limit=200', undefined, admin);
ok(secRes.status === 200 && Array.isArray(secRes.data.items), 'admin lê os logs de segurança', secRes.status);
const prune = await req('POST', '/api/admin/logs/prune', {}, admin);
ok(prune.status === 200 && prune.data.ok === true && Number.isInteger(prune.data.purged), 'admin purge de logs responde', prune.data);

await req('DELETE', '/api/admin/reminders/' + dueRem.data.id, undefined, admin).catch(() => {});
await req('DELETE', '/api/users/' + remUserId, undefined, admin);
await req('DELETE', '/api/members/' + remMemberId, undefined, admin);
await req('DELETE', '/api/members/' + noPhoneId, undefined, admin);

sec('fiado do bar: lançamento, corte na reunião e desconto de 30%');
const compF = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit' }).format(new Date());
const hojeF = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const cadRoster = await req('GET', '/api/members', undefined, admin);
const NEGO = cadRoster.data.find(m => m.name === 'NEGO');
const TUTTY = cadRoster.data.find(m => m.name === 'TUTTY');
ok(!!NEGO && !!TUTTY, 'membros de fixtures para o caderno', [NEGO?.name, TUTTY?.name]);
const fichaDe = (res, nome) => (res.data.membros || []).find(m => m.nome === nome);
const caderno = await req('GET', '/api/fiado', undefined, admin);
ok(caderno.status === 200 && caderno.data.pode_lancar === true && caderno.data.competencia === compF, 'GET /api/fiado (admin) com o mês atual', [caderno.status, caderno.data?.pode_lancar, caderno.data?.competencia]);
const negoFix = fichaDe(caderno, 'NEGO');
ok(!!negoFix && negoFix.total_cents === 5500, 'caderno chega com o fiado lançado no mês', negoFix && negoFix.total_cents);
const compPassado = (() => { const [ya, ym] = compF.split('-').map(Number); const d = new Date(ya, ym - 2, 1); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); })();
const ratto = fichaDe(await req('GET', '/api/fiado?competencia=' + compPassado, undefined, admin), 'RATO');
ok(!!ratto && ratto.desconto_aplicado && ratto.devido_cents === 2800 && ratto.saldo_cents === 0, 'acerto do mês anterior congelou o desconto', ratto);
const lanc = { id: uuid(), member_id: TUTTY.id, competencia: compF, descricao: 'Cerveja long neck (1 un.)', valor_cents: 1500, data: hojeF };
const l1 = await req('POST', '/api/fiado', lanc, admin);
ok(l1.status === 201 && l1.data.valor_cents === 1500, 'POST /api/fiado 201', l1);
const l1b = await req('POST', '/api/fiado', lanc, admin);
ok(l1b.status === 200, 'POST /api/fiado idempotente 200', l1b);
const lZero = await req('POST', '/api/fiado', { id: uuid(), member_id: TUTTY.id, competencia: compF, descricao: 'Copo', valor_cents: 0 }, admin);
ok(lZero.status === 400 && lZero.data.error === 'invalid_input', 'fiado sem valor 400', lZero);
const lDesc = await req('POST', '/api/fiado', { id: uuid(), member_id: TUTTY.id, competencia: compF, descricao: '   ', valor_cents: 1200 }, admin);
ok(lDesc.status === 400, 'fiado sem descrição 400', lDesc);
const lComp = await req('POST', '/api/fiado', { id: uuid(), member_id: TUTTY.id, competencia: '2026-13', descricao: 'Cerveja', valor_cents: 1200 }, admin);
ok(lComp.status === 400, 'competência inválida 400', lComp);
const lAlien = await req('POST', '/api/fiado', { id: uuid(), member_id: uuid(), competencia: compF, descricao: 'Cerveja', valor_cents: 1200 }, admin);
ok(lAlien.status === 404, 'membro inexistente 404', lAlien);
const l1Upd = await req('PATCH', '/api/fiado/' + l1.data.id, { valor_cents: 1800, data: null }, admin);
ok(l1Upd.status === 200 && l1Upd.data.valor_cents === 1800 && l1Upd.data.data === null, 'PATCH da linha 200', l1Upd);
const l1Vazio = await req('PATCH', '/api/fiado/' + l1.data.id, {}, admin);
ok(l1Vazio.status === 400, 'PATCH sem campo 400', l1Vazio);

// A prévia do mês ainda não acertado usa o dia de hoje para o desconto.
const previa = await req('GET', '/api/fiado', undefined, admin);
const negoAntes = fichaDe(previa, 'NEGO');
ok(negoAntes.devido_cents === Math.round(negoAntes.total_cents * 0.7) && negoAntes.pago_em === null, 'prévia mostra 70% do total', [negoAntes.total_cents, negoAntes.devido_cents]);
const msOrd = (await req('GET', '/api/meetings', undefined, admin)).data
  .filter(m => m.kind === 'Ordinária' && m.status !== 'cancelada' && new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit' }).format(new Date(m.scheduled_at)) === compF)
  .map(m => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(m.scheduled_at)))
  .sort();
ok(!!previa.data.prazo && previa.data.prazo.dia === msOrd[msOrd.length - 1], 'corte é a última Reunião Ordinária do mês', [previa.data.prazo && previa.data.prazo.dia, msOrd[msOrd.length - 1]]);
ok(previa.data.desconto_pct === 30, 'desconto de 30% sai do servidor', previa.data.desconto_pct);

// Acertando no dia da reunião: 30% fora. Acertando depois do corte: o mês fecha integral.
const diaPrazo = previa.data.prazo ? previa.data.prazo.dia : hojeF;
const diaDepois = new Date(new Date(diaPrazo + 'T12:00:00').getTime() + 5 * 86400000).toISOString().slice(0, 10);
const semCorte = previa.data.prazo === null;
const atrasado = await req('PUT', '/api/fiado/acerto', { member_id: NEGO.id, competencia: compF, pago_em: diaDepois }, admin);
ok(atrasado.status === 201 && atrasado.data.desconto_cents === (semCorte ? Math.round(atrasado.data.valor_total_cents * 0.3) : 0), 'acerto depois do corte perde o desconto', atrasado.data);
const noPrazo = await req('PUT', '/api/fiado/acerto', { id: uuid(), member_id: NEGO.id, competencia: compF, pago_em: diaPrazo, observacao: 'Pix no balcão' }, admin);
ok(noPrazo.status === 200 && noPrazo.data.desconto_cents === Math.round(noPrazo.data.valor_total_cents * 0.3) && noPrazo.data.valor_pago_cents === noPrazo.data.valor_devido_cents, 'acerto no dia da reunião ganha 30%', noPrazo.data);
const fichaFinal = fichaDe(await req('GET', '/api/fiado', undefined, admin), 'NEGO');
ok(fichaFinal.saldo_cents === 0 && fichaFinal.desconto_aplicado && fichaFinal.pago_em === diaPrazo, 'ficha acertada fica sem saldo', [fichaFinal.saldo_cents, fichaFinal.desconto_aplicado, fichaFinal.pago_em]);
// Copo novo depois do acerto vira saldo do mês, sem reescrever o recibo congelado.
const lDepois = await req('POST', '/api/fiado', { id: uuid(), member_id: NEGO.id, competencia: compF, descricao: 'Água', valor_cents: 1000, data: hojeF }, admin);
const comSaldo = fichaDe(await req('GET', '/api/fiado', undefined, admin), 'NEGO');
ok(lDepois.status === 201 && comSaldo.saldo_cents === 700 && comSaldo.desconto_cents === Math.round(comSaldo.total_cents * 0.3), 'linha depois do acerto abre saldo', [comSaldo.saldo_cents, comSaldo.desconto_cents]);
const parcial = await req('PUT', '/api/fiado/acerto', { member_id: NEGO.id, competencia: compF, pago_em: diaPrazo, valor_pago_cents: 1000 }, admin);
ok(parcial.status === 200 && parcial.data.valor_pago_cents === 1000 && fichaDe(await req('GET', '/api/fiado', undefined, admin), 'NEGO').saldo_cents > 0, 'acerto parcial deixa saldo', parcial.data);
const desfazer = await req('PUT', '/api/fiado/acerto', { member_id: NEGO.id, competencia: compF }, admin);
ok(desfazer.status === 200 && desfazer.data.removed === true, 'acerto sem data desfaz o mês', desfazer);
const semFiadoMes = await req('GET', '/api/fiado?competencia=2001-01', undefined, admin);
ok(semFiadoMes.status === 200 && semFiadoMes.data.membros.length === 0, 'competência sem caderno vem vazia', semFiadoMes.data?.membros?.length);
const compRuim = await req('GET', '/api/fiado?competencia=2026-1', undefined, admin);
ok(compRuim.status === 400, 'competência malformada no GET 400', compRuim);
const lDel = await req('DELETE', '/api/fiado/' + l1.data.id, undefined, admin);
ok(lDel.status === 200 && lDel.data.removed === true, 'DELETE da linha', lDel);
const lDel404 = await req('DELETE', '/api/fiado/' + l1.data.id, undefined, admin);
ok(lDel404.status === 404, 'DELETE de linha removida 404', lDel404);

sec('fiado: quem lança é o cadastro do bar');
const barUserId = uuid();
const barUser = await req('POST', '/api/users', { id: barUserId, name: 'Bar do Tony', member_id: TUTTY.id }, admin);
ok(barUser.status === 201 && barUser.data.user.member_id === TUTTY.id, 'convida um usuário vinculado a um membro', barUser.status);
const barJar = jar();
const barAccept = await req('POST', '/api/auth/accept-invite', { token: barUser.data.invite_token, email: 'bar@carniceiros.mc', password: 'SenhaBar123' }, barJar);
ok(barAccept.status === 200, 'primeiro acesso do usuário do bar', barAccept.status);
const lancNegado = await req('POST', '/api/fiado', { id: uuid(), member_id: NEGO.id, competencia: compF, descricao: 'Cerveja', valor_cents: 2000 }, barJar);
ok(lancNegado.status === 403 && lancNegado.data.error === 'forbidden', 'membro comum não lança 403', lancNegado.status);
const acertoNegado = await req('PUT', '/api/fiado/acerto', { member_id: NEGO.id, competencia: compF, pago_em: hojeF }, barJar);
ok(acertoNegado.status === 403, 'membro comum não acerta 403', acertoNegado.status);
const meComum = await req('GET', '/api/me', undefined, barJar);
ok(meComum.status === 200 && meComum.data.can_fiado === false, '/api/me diz que o membro comum não lança', meComum.data?.can_fiado);
const viuProprio = await req('GET', '/api/fiado', undefined, barJar);
ok(viuProprio.status === 200 && viuProprio.data.pode_lancar === false && viuProprio.data.membros.length === 1 && viuProprio.data.membros[0].nome === 'TUTTY', 'cada um vê só o próprio fiado', viuProprio.data?.membros?.map(m => m.nome));
const marcou = await req('PATCH', '/api/members/' + TUTTY.id, { pode_fiado: true }, admin);
ok(marcou.status === 200 && marcou.data.pode_fiado === true, 'PATCH do membro liga pode_fiado', marcou);
const meBar = await req('GET', '/api/me', undefined, barJar);
ok(meBar.status === 200 && meBar.data.can_fiado === true, '/api/me devolve can_fiado de quem é do bar', meBar.data?.can_fiado);
const lancBar = await req('POST', '/api/fiado', { id: uuid(), member_id: NEGO.id, competencia: compF, descricao: 'Whisky duplo', valor_cents: 2500, data: hojeF }, barJar);
ok(lancBar.status === 201, 'o bar lança no caderno de outro integrante', lancBar.status);
const cadernoBar = await req('GET', '/api/fiado', undefined, barJar);
ok(cadernoBar.status === 200 && cadernoBar.data.pode_lancar === true && cadernoBar.data.membros.length > 1, 'o bar vê o caderno inteiro', cadernoBar.data?.membros?.length);
await req('DELETE', '/api/fiado/' + lancBar.data.id, undefined, barJar);
const marcouOff = await req('PATCH', '/api/members/' + TUTTY.id, { pode_fiado: false }, admin);
ok(marcouOff.status === 200 && marcouOff.data.pode_fiado === false, 'desmarcar o bar fecha a rota', marcouOff);
const lancDepois = await req('POST', '/api/fiado', { id: uuid(), member_id: NEGO.id, competencia: compF, descricao: 'Cerveja', valor_cents: 2000 }, barJar);
ok(lancDepois.status === 403, 'desmarcado não lança mais', lancDepois.status);
const auditFiado = await req('GET', '/api/admin/audit?limit=200', undefined, admin);
ok(auditFiado.data.items.some(e => e.action === 'fiado_create') && auditFiado.data.items.some(e => e.action === 'fiado_acerto'), 'auditoria registra o caderno', auditFiado.data.items.slice(0, 6).map(e => e.action));
const secFiado = await req('GET', '/api/admin/security?limit=200', undefined, admin);
ok(secFiado.data.items.some(e => String(e.detail?.guard ?? '') === 'fiado'), 'negação de fiado vira log de segurança', secFiado.status);

// Fecha o caderno aberto pelo teste: os fixtures voltam ao estado de antes da bateria.
const cadernoFechamento = await req('GET', '/api/fiado', undefined, admin);
for (const m of cadernoFechamento.data.membros || []) {
  for (const l of m.lancamentos) await req('DELETE', '/api/fiado/' + l.id, undefined, admin);
  if (m.pago_em) await req('PUT', '/api/fiado/acerto', { member_id: m.member_id, competencia: compF }, admin);
}
const sobraNeo = fichaDe(await req('GET', '/api/fiado', undefined, admin), 'NEGO');
ok(!sobraNeo || sobraNeo.total_cents === 0, 'caderno do mês volta a limpo', sobraNeo && sobraNeo.total_cents);
await req('DELETE', '/api/users/' + barUserId, undefined, admin);

sec('agenda em imagem para o grupo AGENDA 2027');
// A janela é a lista que o app desenha: os próximos compromissos com quem confirmou. O envio é sempre
// disparado por tarefa marcada no /api/me, e a trava é chaveada pela data do primeiro item mostrado.
// As sessões dos testes anteriores já caíram, então aqui nasce uma diretoria e um membro só para a janela.
const fmtSP = d => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
const amanhaSP = fmtSP(new Date(Date.now() + 86_400_000));
const agDirMemberId = uuid();
await req('POST', '/api/members', { id: agDirMemberId, name: 'Teste Janela', cargo: 'DIRETORIA', patch: 'FULL PATCH' }, admin);
const agDirUserId = uuid();
const agDirCriado = await req('POST', '/api/users', { id: agDirUserId, name: 'Teste Janela', member_id: agDirMemberId }, admin);
const agDirJar = jar();
const agDirAceite = await req('POST', '/api/auth/accept-invite', { token: agDirCriado.data.invite_token, email: 'janela@carniceiros.mc', password: 'SenhaJanela123' }, agDirJar);
ok(agDirAceite.status === 200, 'diretoria da janela entra na central', agDirAceite.status);
const agComumMemberId = uuid();
await req('POST', '/api/members', { id: agComumMemberId, name: 'Teste Janela Comum', patch: 'PROSPECT' }, admin);
const agComumUserId = uuid();
const agComumCriado = await req('POST', '/api/users', { id: agComumUserId, name: 'Teste Janela Comum', member_id: agComumMemberId }, admin);
const agComumJar = jar();
const agComumAceite = await req('POST', '/api/auth/accept-invite', { token: agComumCriado.data.invite_token, email: 'janelacomum@carniceiros.mc', password: 'SenhaComum123' }, agComumJar);
ok(agComumAceite.status === 200, 'membro comum da janela entra na central', agComumAceite.status);
const evJanela = uuid();
const criaJanela = await req('POST', '/api/events', {
  id: evJanela, title: 'Encontro da janela', kind: 'Festa', event_date: amanhaSP, start_time: '20:00', end_time: '23:00',
  location: 'Galpão da janela', fixado: true, meetup_time: '18:30', meetup_location: 'Posto da beira',
}, admin);
ok(criaJanela.status === 201, 'calendário da janela ganha um compromisso fixado', criaJanela.status);
const janelaMembro = await req('GET', '/api/whatsapp/agenda', undefined, agComumJar);
ok(janelaMembro.status === 403, 'membro comum não consulta a janela do AGENDA 2027', janelaMembro.status);
const janelaLead = await req('GET', '/api/whatsapp/agenda', undefined, agDirJar);
ok(janelaLead.status === 200 && Array.isArray(janelaLead.data.eventos), 'diretoria consulta a janela da agenda', janelaLead.status);
const janelaAdmin = await req('GET', '/api/whatsapp/agenda', undefined, admin);
const datasJanela = (janelaAdmin.data.eventos || []).map(e => e.event_date);
ok(janelaAdmin.status === 200 && janelaAdmin.data.limite === 4 && datasJanela.length > 0 && datasJanela.length <= 4, 'janela devolve no máximo os 4 próximos', { limite: janelaAdmin.data?.limite, n: datasJanela.length });
ok(datasJanela[0] === amanhaSP, 'a janela começa pelo compromisso mais próximo', datasJanela);
ok(datasJanela.every((d, i) => d >= fmtSP(new Date()) && (i === 0 || datasJanela[i - 1] <= d)), 'a janela só tem datas futuras, em ordem', datasJanela);
ok(janelaAdmin.data.desde === datasJanela[0] && janelaAdmin.data.ate === datasJanela[datasJanela.length - 1], 'a janela declara o período coberto', { desde: janelaAdmin.data?.desde, ate: janelaAdmin.data?.ate });
const itemJanela = (janelaAdmin.data.eventos || []).find(e => e.id === evJanela);
ok(itemJanela?.fixado === true && itemJanela?.meetup_location === 'Posto da beira' && itemJanela?.meetup_time === '18:30', 'o item traz o que a imagem desenha: selo FIXADOS e o encontro', itemJanela);
ok(typeof janelaAdmin.data.confirmados === 'object' && Object.values(janelaAdmin.data.confirmados).every(Array.isArray), 'o mapa de confirmados traz listas de nomes', janelaAdmin.data.confirmados);
const reqImgAgenda = async (rota, bytes, tipo = 'image/jpeg', jarra = admin) => {
  const r = await fetch(`${API}/api/whatsapp/agenda/imagem${rota}`, {
    method: 'POST', headers: { 'content-type': tipo, ...(jarra ? { cookie: jarra.header() } : {}) }, body: bytes,
  });
  return { status: r.status, data: await r.json().catch(() => null) };
};
const agAnon = await reqImgAgenda('?motivo=botao', JPEG, 'image/jpeg', null);
ok(agAnon.status === 401, 'anônimo não sobe imagem da agenda', agAnon.status);
const agMembro = await reqImgAgenda('?motivo=botao', JPEG, 'image/jpeg', agComumJar);
ok(agMembro.status === 403, 'membro comum não sobe imagem da agenda', agMembro.status);
const agMotivo = await reqImgAgenda('?motivo=qualquer', JPEG);
ok(agMotivo.status === 400 && agMotivo.data.error === 'invalid_input', 'motivo fora da lista é rejeitado', agMotivo);
const agLixo = await reqImgAgenda('?motivo=botao', new TextEncoder().encode('isto não é uma imagem'));
ok(agLixo.status === 422 && agLixo.data.error === 'invalid_upload', 'corpo que não é imagem é rejeitado', agLixo);
const agGrande = await reqImgAgenda('?motivo=botao', new Uint8Array(2.5 * 1024 * 1024));
ok(agGrande.status === 422 && agGrande.data.error === 'invalid_upload', 'imagem acima de 2 MB é rejeitada', agGrande);
const agAutoSemTarefa = await reqImgAgenda('?motivo=auto', JPEG);
ok(agAutoSemTarefa.status === 409 && agAutoSemTarefa.data.error === 'agenda_sem_tarefa', 'auto sem tarefa marcada não reescreve a janela', agAutoSemTarefa);
const agBotao = await reqImgAgenda('?motivo=botao', JPEG);
ok(agBotao.status === 502 && ['whatsapp_not_configured', 'whatsapp_unavailable'].includes(agBotao.data?.error), 'JPEG válido passa na validação e morre na falta do WhatsApp', agBotao);
// O automático é opt-in: só existe depois de um envio manual bem-sucedido, que aqui é simulado pela marca.
const meDesligado = await req('GET', '/api/me', undefined, admin);
ok(meDesligado.status === 200 && meDesligado.data.agenda_pendente === null, 'com a janela desligada, /api/me não entrega tarefa de imagem', meDesligado.data.agenda_pendente);
await ctl('semar', { lock_key: 'agenda_imagem:local-a:auto', record: { armado_em: new Date().toISOString(), desde: datasJanela[0] } });
await ctl('semar', { lock_key: `agenda_imagem:local-a:janela:${datasJanela[0]}`, record: {} });
const meComJanela = await req('GET', '/api/me', undefined, admin);
ok(meComJanela.status === 200 && meComJanela.data.agenda_pendente === datasJanela[0], 'com a janela ligada, /api/me pede a imagem ao app', meComJanela.data.agenda_pendente);
const agAuto = await reqImgAgenda('?motivo=auto', JPEG);
ok(agAuto.status === 502 && ['whatsapp_not_configured', 'whatsapp_unavailable'].includes(agAuto.data?.error), 'auto com tarefa marcada chega até o WhatsApp', agAuto);
const meDepoisDaFalha = await req('GET', '/api/me', undefined, admin);
ok(meDepoisDaFalha.data.agenda_pendente === null, 'falha recente segura a janela e não alaga o grupo', meDepoisDaFalha.data.agenda_pendente);
const meMembro = await req('GET', '/api/me', undefined, agComumJar);
ok(meMembro.status === 200 && meMembro.data.agenda_pendente === null, 'membro comum nunca recebe a tarefa da janela', meMembro.data.agenda_pendente);
const janelaDir = await req('GET', '/api/whatsapp/agenda', undefined, agDirJar);
ok(janelaDir.data.desde === janelaAdmin.data.desde && janelaDir.data.ate === janelaAdmin.data.ate, 'a janela é a mesma para quem aperta o botão', { dir: janelaDir.data.desde, admin: janelaAdmin.data.desde });
await req('DELETE', '/api/events/' + evJanela, undefined, admin);
await req('DELETE', '/api/users/' + agDirUserId, undefined, admin);
await req('DELETE', '/api/members/' + agDirMemberId, undefined, admin);
await req('DELETE', '/api/users/' + agComumUserId, undefined, admin);
await req('DELETE', '/api/members/' + agComumMemberId, undefined, admin);

sec('painel: mensalidade própria no /api/me e ranking de presença');
await fetch(BASE + '/__local/control', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'reset-limiter' }) });
const anonRank = await req('GET', '/api/ranking');
ok(anonRank.status === 401, 'anônimo não lê o ranking de presença', anonRank.status);

const painelMemberId = uuid();
await req('POST', '/api/members', { id: painelMemberId, name: 'Teste Painel Cheio', cargo: 'GERAL', funcao: null, patch: 'FULL PATCH' }, admin);
const painelUserId = uuid();
const painelUser = await req('POST', '/api/users', { id: painelUserId, name: 'Teste Painel Cheio', member_id: painelMemberId }, admin);
const painelJar = jar();
const painelAceite = await req('POST', '/api/auth/accept-invite', { token: painelUser.data.invite_token, email: 'painelcheio@carniceiros.mc', password: 'SenhaPainel123' }, painelJar);
ok(painelAceite.status === 200, 'integrante do painel entra na central', painelAceite.status);

const mePainel = await req('GET', '/api/me', undefined, painelJar);
const mm0 = mePainel.data.minha_mensalidade;
ok(mm0 && mm0.status === 'pendente' && mm0.valor_cents > 0 && mm0.lancada_em === null, '/api/me entrega a mensalidade do mês do integrante', mm0);
const meAdminSemVinculo = await req('GET', '/api/me', undefined, admin);
ok(meAdminSemVinculo.status === 200 && (meAdminSemVinculo.data.member_id ? meAdminSemVinculo.data.minha_mensalidade !== null : meAdminSemVinculo.data.minha_mensalidade === null), 'mensalidade própria só existe para quem tem cadastro', { membro: meAdminSemVinculo.data.member_id, mm: meAdminSemVinculo.data.minha_mensalidade });

const paga = await req('PUT', '/api/mensalidade', { member_id: painelMemberId, competencia: mm0.competencia, status: 'pago' }, admin);
ok([200, 201].includes(paga.status) && paga.data.status === 'pago', 'tesouraria baixa a mensalidade do integrante', paga);
const mePago = await req('GET', '/api/me', undefined, painelJar);
ok(mePago.data.minha_mensalidade.status === 'pago' && mePago.data.minha_mensalidade.lancada_em && mePago.data.minha_mensalidade.competencia === mm0.competencia, 'o painel vê a mensalidade quitada do mês', mePago.data.minha_mensalidade);
const valorProprio = await req('PUT', '/api/mensalidade/valor', { member_id: painelMemberId, mensalidade_cents: 4500 }, admin);
ok(valorProprio.status === 200 && valorProprio.data.mensalidade_cents === 4500, 'valor próprio do cadastro é gravado', valorProprio.data);
const meProprio = await req('GET', '/api/me', undefined, painelJar);
ok(meProprio.data.minha_mensalidade.valor_cents === 4500, 'o painel mostra o valor do cadastro em vez do padrão do clube', meProprio.data.minha_mensalidade?.valor_cents);
await req('PUT', '/api/mensalidade/valor', { member_id: painelMemberId, mensalidade_cents: null }, admin);
await req('PUT', '/api/mensalidade', { member_id: painelMemberId, competencia: mm0.competencia, status: 'pendente' }, admin);

const rank0 = await req('GET', '/api/ranking', undefined, painelJar);
const linha0 = rank0.data.itens.find(i => i.member_id === painelMemberId);
ok(rank0.status === 200 && Array.isArray(rank0.data.itens) && rank0.data.itens.length > 0, 'qualquer integrante do clube lê o ranking', rank0.status);
ok(linha0 && linha0.total === 0 && linha0.reunioes === 0 && linha0.eventos === 0, 'quem nunca foi chamado aparece com zero', linha0);
ok(rank0.data.eu && rank0.data.eu.member_id === painelMemberId && rank0.data.eu.posicao === rank0.data.itens.findIndex(i => i.member_id === painelMemberId) + 1, 'o próprio integrante volta com a posição na fila', rank0.data.eu);
ok(rank0.data.itens.every((i, n) => n === 0 || rank0.data.itens[n - 1].total >= i.total), 'o ranking vem do mais presente para o menos presente', rank0.data.itens.map(i => i.total));

const painelMeetId = uuid();
await req('POST', '/api/meetings', { id: painelMeetId, title: 'Reunião do painel', kind: 'Ordinária', location: 'Sede', scheduled_at: new Date(Date.now() - 7 * 86400_000).toISOString() }, admin);
const painelFaltosoId = uuid();
await req('POST', '/api/members', { id: painelFaltosoId, name: 'Teste Painel Justificado', cargo: 'GERAL', funcao: null, patch: 'PROSPECT' }, admin);
const chamadoPainel = await req('POST', `/api/meetings/${painelMeetId}/attendance`, { member_id: painelMemberId, status: 'presente' }, admin);
const chamadoJust = await req('POST', `/api/meetings/${painelMeetId}/attendance`, { member_id: painelFaltosoId, status: 'justificado' }, admin);
ok(chamadoPainel.status === 201 && chamadoJust.status === 201, 'chamada da reunião registrada para a conferência', { presente: chamadoPainel.status, justificado: chamadoJust.status });
const painelEvId = uuid();
await req('POST', '/api/events', { id: painelEvId, title: 'Rolê conferido do painel', kind: 'Passeio', ...clubWall(-3 * 86400_000) }, admin);
const conferPainel = await req('POST', `/api/events/${painelEvId}/rsvp/conferir`, { member_id: painelMemberId, presenca_real: 'foi' }, admin);
ok(conferPainel.status === 201, 'presença do evento conferida na chamada', conferPainel.status);

const rank1 = await req('GET', '/api/ranking', undefined, painelJar);
const linha1 = rank1.data.itens.find(i => i.member_id === painelMemberId);
ok(linha1.reunioes === 1 && linha1.eventos === 1 && linha1.total === 2, 'reunião com chamada e evento conferido somam no mesmo número', linha1);
ok(rank1.data.base.reunioes >= 1 && rank1.data.base.eventos >= 1, 'a base informa quantos compromissos foram conferidos', rank1.data.base);
const linhaJust = rank1.data.itens.find(i => i.member_id === painelFaltosoId);
ok(linhaJust && linhaJust.total === 0, 'quem só justificou a falta não pontua', linhaJust);

const painelZeroId = uuid();
await req('POST', '/api/members', { id: painelZeroId, name: 'Teste Painel Só Aviso', cargo: 'GERAL', funcao: null, patch: 'PROSPECT' }, admin);
const putZero = await req('PUT', `/api/events/${painelEvId}/rsvp`, { member_id: painelZeroId, status: 'confirmado' }, admin);
ok(putZero.status === 200, 'liderança confirma alguém no evento passado', putZero.status);
const rank2 = await req('GET', '/api/ranking', undefined, painelJar);
const linhaZero = rank2.data.itens.find(i => i.member_id === painelZeroId);
ok(linhaZero && linhaZero.total === 0, 'aviso de agenda sem conferência não vira presença', linhaZero);
await req('PATCH', '/api/members/' + painelZeroId, { active: false }, admin);
const rank3 = await req('GET', '/api/ranking', undefined, painelJar);
ok(!rank3.data.itens.some(i => i.member_id === painelZeroId), 'integrante desligado sai do ranking', rank3.data.itens.length);

await req('DELETE', '/api/events/' + painelEvId, undefined, admin);
await req('DELETE', '/api/meetings/' + painelMeetId, undefined, admin);
await req('DELETE', '/api/users/' + painelUserId, undefined, admin);
await req('DELETE', '/api/members/' + painelMemberId, undefined, admin);
await req('DELETE', '/api/members/' + painelZeroId, undefined, admin);
await req('DELETE', '/api/members/' + painelFaltosoId, undefined, admin);

console.log('\n=========================');
console.log('PASS: ' + pass + '  FAIL: ' + fail);
console.log(fail === 0 ? 'ALL GREEN' : 'HAS FAILURES');
process.exit(fail === 0 ? 0 : 1);