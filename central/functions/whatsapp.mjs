const EVO_BASE = 'https://earring-harmless-habitual.ngrok-free.dev';
const INSTANCE = 'carniceiros';
const GROUP_JID = '120363433671610607@g.us';

const KIND_EMOJI = { 'Festa': '🎉', 'Passeio': '🏍️', 'Reunião': '📋', 'Evento externo': '🌍', 'Outro': '📌' };
const kindEmoji = k => KIND_EMOJI[k] || '📌';

function formatDate(iso) {
  const [y, m, d] = String(iso).split('-');
  return `${d}/${m}/${y}`;
}

// Evolution expects digits with country code. Accepts BR local (10-11) or full (12-13) numbers.
export function normalizePhone(raw) {
  const digits = String(raw ?? '').replace(/\D/g, '');
  if (!digits) return null;
  if (digits.length >= 12 && digits.length <= 13) return digits;
  if (digits.length >= 10 && digits.length <= 11) return `55${digits}`;
  return null;
}

async function evoSend(number, text) {
  const apiKey = Deno.env.get('EVO_API_KEY');
  if (!apiKey) throw new Error('whatsapp_not_configured');
  const res = await fetch(`${EVO_BASE}/message/sendText/${INSTANCE}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', apikey: apiKey },
    body: JSON.stringify({ number, text }),
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error('whatsapp_send_failed');
}

export function eventSummary(event) {
  const lines = [
    '📅 *Novo evento na agenda — Carniceiros MC*',
    '',
    `${kindEmoji(event.kind)} *${event.title}*`,
    '',
    `📅 Data: ${formatDate(event.event_date)}`,
  ];
  if (event.start_time) lines.push(`🕒 Horário: ${event.start_time}${event.end_time ? ' às ' + event.end_time : ''}`);
  if (event.location) lines.push(`📍 Local: ${event.location}`);
  if (event.description) lines.push('', event.description.slice(0, 300));
  lines.push('', event.source === 'ia' ? '_Evento lido do panfleto pela IA da central._' : '_Evento adicionado à agenda do clube._');
  return lines.join('\n');
}

export async function notifyEventCreated(event) {
  const apiKey = Deno.env.get('EVO_API_KEY');
  if (!apiKey || !GROUP_JID) return;
  await fetch(`${EVO_BASE}/message/sendText/${INSTANCE}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', apikey: apiKey },
    body: JSON.stringify({ number: GROUP_JID, text: eventSummary(event) }),
    signal: AbortSignal.timeout(8000),
  });
}

export function inviteMessage(name, url) {
  return [
    '*Carniceiros MC - central do clube*',
    `Olá, ${name}! Cadastre seu acesso (somente leitura) pelo link abaixo:`,
    url,
    '',
    '_O link vale por 7 dias e só pode ser usado uma vez._',
  ].join('\n');
}

export async function sendInviteWhatsApp(number, name, url) {
  await evoSend(number, inviteMessage(name, url));
}

export function agendaListMessage(events, confirmados = {}) {
  const lines = ['📅 *Agenda Carniceiros MC — próximos eventos*', ''];
  if (!events.length) lines.push('Nenhum evento futuro na agenda.', '');
  for (const e of events.slice(0, 15)) {
    lines.push(`${kindEmoji(e.kind)} *${e.title}*`);
    let when = `📅 ${formatDate(e.event_date)}`;
    if (e.start_time) when += ` · 🕒 ${e.start_time}${e.end_time ? ' às ' + e.end_time : ''}`;
    if (e.location) when += ` · 📍 ${e.location}`;
    lines.push(when);
    const names = confirmados[e.id] || [];
    if (names.length) {
      lines.push(`✅ *Confirmados (${names.length}):*`);
      for (const n of names.slice(0, 12)) lines.push(`   • ${n}`);
      if (names.length > 12) lines.push(`   … e mais ${names.length - 12}`);
    }
    lines.push('');
  }
  if (events.length > 15) lines.push(`… e mais ${events.length - 15} evento(s).`, '');
  lines.push('_Lista enviada pela central do clube._');
  return lines.join('\n');
}

export async function sendAgendaList(events, confirmados = {}) {
  if (!GROUP_JID) throw new Error('whatsapp_not_configured');
  await evoSend(GROUP_JID, agendaListMessage(events, confirmados));
  return events.length;
}