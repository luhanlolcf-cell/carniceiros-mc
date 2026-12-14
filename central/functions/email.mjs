// Resend transactional email. Opt-in: nothing sends until RESEND_API_KEY + EMAIL_FROM exist.
// One batch request keeps member addresses private (each item is its own email) and avoids per-message rate limits.

const RESEND_BATCH = 'https://api.resend.com/emails/batch';
const BATCH_SIZE = 100;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isValidEmail(value) {
  return typeof value === 'string' && value.length <= 160 && EMAIL_RE.test(value);
}

function formatDate(iso) {
  const [y, m, d] = String(iso).split('-');
  return `${d}/${m}/${y}`;
}

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const KIND_EMOJI = { 'Festa': '🎉', 'Passeio': '🏍️', 'Reunião': '📋', 'Evento externo': '🌍', 'Open House': '🏠', 'Outro': '📌' };
const kindEmoji = k => KIND_EMOJI[k] || '📌';

export function eventEmail(event) {
  // O mesmo aviso sai quando a data vira FIXADA: o assunto deixa claro que já está confirmada.
  const subject = `${event.fixado === true ? 'Data fixada na agenda' : 'Novo evento na agenda'} — ${String(event.title).replace(/[\r\n]+/g, ' ')}`;
  const when = formatDate(event.event_date) + (event.start_time ? ` · ${event.start_time}${event.end_time ? ' às ' + event.end_time : ''}` : '');
  const kicker = event.fixado === true ? '📌 Data fixada na agenda' : '📅 Novo evento na agenda';
  const facts = [['📅 Data', formatDate(event.event_date)]];
  if (event.start_time) facts.push(['🕒 Horário', event.start_time + (event.end_time ? ' às ' + event.end_time : '')]);
  if (event.location) facts.push(['📍 Local', event.location]);
  const meet = [event.meetup_time, event.meetup_location].filter(Boolean).join(' · ');
  if (meet) facts.push(['🚏 Encontro', meet]);
  if (event.kind) facts.push(['🏷️ Tipo', event.kind]);

  const text = [
    'Carniceiros MC — central do clube',
    kicker,
    '',
    `${kindEmoji(event.kind)} ${event.title}`,
    '',
    ...facts.map(([k, v]) => `${k}: ${v}`),
    ...(event.description ? ['', event.description] : []),
    '',
    'Abra a central do clube para confirmar sua presença.',
  ].join('\n');

  const rows = facts.map(([k, v]) =>
    `<tr><td style="padding:6px 14px 6px 0;color:#b39b7d;font-size:13px;white-space:nowrap;vertical-align:top">${esc(k)}</td><td style="padding:6px 0;color:#f2e9dc;font-size:14px">${esc(v)}</td></tr>`).join('');
  const html = `<!doctype html><html lang="pt-BR"><body style="margin:0;background:#16100c;padding:24px;font-family:system-ui,Segoe UI,Roboto,sans-serif">
<table role="presentation" style="max-width:560px;margin:0 auto;background:#241a12;border:1px solid #6b4a2f;border-radius:12px;padding:32px">
<tr><td>
<div style="color:#e0a458;font-size:12px;letter-spacing:.12em;text-transform:uppercase;font-weight:700">Carniceiros MC · central do clube</div>
<h1 style="color:#f2e9dc;font-size:23px;margin:16px 0 6px">${kindEmoji(event.kind)} ${esc(event.title)}</h1>
<div style="color:#b39b7d;font-size:13px;margin-bottom:20px">${esc(kicker)} · ${esc(when)}</div>
<table role="presentation" style="border-collapse:collapse">${rows}</table>
${event.description ? `<p style="color:#f2e9dc;font-size:14px;line-height:1.7;margin:22px 0 0;white-space:pre-line">${esc(event.description)}</p>` : ''}
<p style="color:#b39b7d;font-size:12px;line-height:1.6;margin:28px 0 0;border-top:1px solid #6b4a2f;padding-top:18px">Você recebe este e-mail porque é membro do clube. Abra a central do clube para confirmar sua presença.</p>
</td></tr></table></body></html>`;

  return { subject, html, text };
}

export function agendaEmail(events, confirmados = {}) {
  const list = events.slice(0, 15);
  const subject = 'Agenda Carniceiros MC — próximos eventos';
  const namesOf = e => (confirmados[e.id] || []).slice(0, 12);
  const extraOf = e => { const n = (confirmados[e.id] || []).length; return n > 12 ? n - 12 : 0; };
  const whenOf = e => formatDate(e.event_date) + (e.start_time ? ` · ${e.start_time}${e.end_time ? ' às ' + e.end_time : ''}` : '');
  const meetupOf = e => [e.meetup_time, e.meetup_location].filter(Boolean).join(' · ');

  const text = [
    'Carniceiros MC — central do clube',
    '📅 Agenda — próximos eventos',
    '',
    ...(list.length ? list.flatMap(e => {
      const names = namesOf(e), extra = extraOf(e), meet = meetupOf(e);
      return [
        `${kindEmoji(e.kind)} ${e.title}`,
        `📅 ${whenOf(e)}${e.location ? ` · 📍 ${e.location}` : ''}`,
        ...(meet ? [`🚏 Encontro: ${meet}`] : []),
        ...(names.length ? [`✅ Confirmados (${(confirmados[e.id] || []).length}):`, ...names.map(n => `   • ${n}`), ...(extra ? [`   … e mais ${extra}`] : [])] : []),
        '',
      ];
    }) : ['Nenhum evento futuro na agenda.', '']),
    ...(events.length > 15 ? [`… e mais ${events.length - 15} evento(s).`, ''] : []),
    'Lista enviada pela central do clube.',
  ].join('\n');

  const items = list.map(e => {
    const names = namesOf(e), extra = extraOf(e), total = (confirmados[e.id] || []).length, meet = meetupOf(e);
    const conf = total ? `<div style="color:#e0a458;font-size:12px;font-weight:700;margin-top:10px">✅ Confirmados (${total})</div>
<div style="margin-top:4px">${names.map(n => `<div style="color:#f2e9dc;font-size:13px;padding:3px 0 3px 14px">• ${esc(n)}</div>`).join('')}${extra ? `<div style="color:#b39b7d;font-size:12px;padding:3px 0 3px 14px">… e mais ${extra}</div>` : ''}</div>` : '';
    return `<div style="padding:18px 0;border-bottom:1px solid #6b4a2f">
<div style="color:#f2e9dc;font-size:16px;font-weight:600">${kindEmoji(e.kind)} ${esc(e.title)}</div>
<div style="color:#b39b7d;font-size:13px;margin-top:6px">📅 ${esc(whenOf(e))}${e.location ? ` · 📍 ${esc(e.location)}` : ''}</div>
${meet ? `<div style="color:#b39b7d;font-size:13px;margin-top:4px">🚏 Encontro: ${esc(meet)}</div>` : ''}
${conf}
</div>`;
  }).join('');
  const html = `<!doctype html><html lang="pt-BR"><body style="margin:0;background:#16100c;padding:24px;font-family:system-ui,Segoe UI,Roboto,sans-serif">
<table role="presentation" style="max-width:560px;margin:0 auto;background:#241a12;border:1px solid #6b4a2f;border-radius:12px;padding:32px">
<tr><td>
<div style="color:#e0a458;font-size:12px;letter-spacing:.12em;text-transform:uppercase;font-weight:700">Carniceiros MC · central do clube</div>
<h1 style="color:#f2e9dc;font-size:22px;margin:16px 0 8px">📅 Agenda — próximos eventos</h1>
${list.length ? items : '<p style="color:#b39b7d;font-size:14px;margin:8px 0 0">Nenhum evento futuro na agenda.</p>'}
${events.length > 15 ? `<p style="color:#b39b7d;font-size:13px;margin:14px 0 0">… e mais ${events.length - 15} evento(s).</p>` : ''}
<p style="color:#b39b7d;font-size:12px;line-height:1.6;margin:28px 0 0;border-top:1px solid #6b4a2f;padding-top:18px">Você recebe este e-mail porque é membro do clube. Abra a central do clube para confirmar sua presença.</p>
</td></tr></table></body></html>`;

  return { subject, html, text };
}

export function createResendTransport({ getToken, getFrom, endpoint = RESEND_BATCH, timeoutMs = 10000 }) {
  return {
    configured() { return Boolean(getToken() && getFrom()); },
    async send(messages) {
      const token = getToken(), from = getFrom();
      if (!token || !from) throw new Error('email_not_configured');
      if (!messages.length) return 0;
      let sent = 0;
      for (let i = 0; i < messages.length; i += BATCH_SIZE) {
        const batch = messages.slice(i, i + BATCH_SIZE).map(m => ({ from, ...m }));
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
          body: JSON.stringify(batch),
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (!res.ok) {
          let detail = '';
          try { const j = await res.json(); detail = typeof j?.message === 'string' ? j.message : (typeof j?.name === 'string' ? j.name : ''); } catch { /* corpo não-JSON */ }
          console.error(`resend_send_failed status=${res.status} ${detail}`.trim());
          throw new Error('email_send_failed');
        }
        sent += batch.length;
      }
      return sent;
    },
  };
}

// Gmail SMTP transport for the Deno edge runtime. Opt-in: used when GMAIL_USER + GMAIL_APP_PASSWORD are set.
// Implicit TLS to smtp.gmail.com:465. From is always the authenticated user (Gmail rejects other senders).
// The app password requires 2-Step Verification on the Google account. No secret values are logged.

function toBase64(bytes) {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  return btoa(bin);
}

function wrapBase64(value) {
  return (value.match(/.{1,76}/g) || []).join('\r\n');
}

function encodeHeader(value) {
  return '=?UTF-8?B?' + toBase64(new TextEncoder().encode(String(value))) + '?=';
}

function buildMime({ from, fromName, to, subject, html, text }) {
  const boundary = 'alt_' + crypto.randomUUID().replace(/-/g, '');
  const headers = [
    `From: ${fromName ? encodeHeader(fromName) + ' ' : ''}<${from}>`,
    `To: <${to}>`,
    `Subject: ${encodeHeader(subject)}`,
    `Date: ${new Date().toUTCString().replace(/\bGMT\b/, '+0000')}`,
    `Message-ID: <${crypto.randomUUID()}@mail.gmail.com>`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
  ];
  const parts = [
    `--${boundary}`,
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    wrapBase64(toBase64(new TextEncoder().encode(text || ''))),
    `--${boundary}`,
    'Content-Type: text/html; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    wrapBase64(toBase64(new TextEncoder().encode(html || ''))),
    `--${boundary}--`,
    '',
  ];
  return headers.join('\r\n') + '\r\n\r\n' + parts.join('\r\n');
}

export function createSmtpTransport({ getUser, getPass, getDisplayName, host = 'smtp.gmail.com', port = 465, timeoutMs = 15000 }) {
  const encoder = new TextEncoder(), decoder = new TextDecoder();

  function configured() { return Boolean(getUser() && getPass()); }

  async function openSession() {
    const conn = await Promise.race([
      Deno.connectTls({ hostname: host, port }),
      new Promise((_, rej) => setTimeout(() => rej(new Error('connect_timeout')), timeoutMs)),
    ]);
    let rbuf = '';
    const withTimeout = p => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('io_timeout')), timeoutMs))]);

    async function readResponse() {
      const end = Date.now() + timeoutMs;
      for (;;) {
        const parts = rbuf.split('\r\n');
        const complete = parts.slice(0, -1);
        for (let i = 0; i < complete.length; i++) {
          if (/^\d{3}( |$)/.test(complete[i])) {
            rbuf = parts.slice(i + 1).join('\r\n');
            return { code: parseInt(complete[i].slice(0, 3), 10), text: complete.slice(0, i + 1).join(' | ').slice(0, 200) };
          }
        }
        if (Date.now() > end) throw new Error('read_timeout');
        const chunk = new Uint8Array(4096);
        const n = await withTimeout(conn.read(chunk));
        if (n === null) throw new Error('connection_closed');
        if (n > 0) rbuf += decoder.decode(chunk.subarray(0, n), { stream: true });
      }
    }

    async function command(line, expected) {
      await withTimeout(conn.write(encoder.encode(line + '\r\n')));
      const res = await readResponse();
      if (!expected.includes(res.code)) {
        const error = new Error('smtp_unexpected_' + res.code);
        error.detail = `${line.split(' ')[0]} -> ${res.code} ${res.text}`;
        throw error;
      }
      return res;
    }

    async function writeData(raw) {
      const stuffed = raw.split('\r\n').map(l => (l.startsWith('.') ? '.' + l : l)).join('\r\n');
      await withTimeout(conn.write(encoder.encode(stuffed + '\r\n.\r\n')));
    }

    return { command, readResponse, writeData, close() { try { conn.close(); } catch { /* ignore */ } } };
  }

  async function send(messages) {
    const user = getUser(), pass = getPass();
    if (!user || !pass) throw new Error('email_not_configured');
    if (!messages.length) return 0;
    const from = user, fromName = typeof getDisplayName === 'function' ? getDisplayName() : '';
    let session;
    try {
      session = await openSession();
      const banner = await session.readResponse();
      if (banner.code !== 220) throw Object.assign(new Error('smtp_bad_banner'), { detail: `banner ${banner.code} ${banner.text}` });
      await session.command('EHLO localhost', [250]);
      await session.command('AUTH PLAIN ' + btoa('\u0000' + user + '\u0000' + pass), [235]);
      let sent = 0;
      for (const m of messages) {
        const to = Array.isArray(m.to) ? m.to[0] : m.to;
        try {
          await session.command(`MAIL FROM:<${from}>`, [250]);
          await session.command(`RCPT TO:<${to}>`, [250, 251]);
          await session.command('DATA', [354]);
          await session.writeData(buildMime({ from, fromName, to, subject: m.subject, html: m.html, text: m.text }));
          const done = await session.readResponse();
          if (done.code !== 250) throw Object.assign(new Error('smtp_data_rejected'), { detail: `DATA -> ${done.code} ${done.text}` });
          sent++;
        } catch (error) {
          console.error('smtp_message_failed', error?.detail || error?.message || String(error));
          try { await session.command('RSET', [250]); } catch { /* ignore */ }
        }
      }
      try { await session.command('QUIT', [221]); } catch { /* ignore */ }
      if (sent === 0) throw new Error('email_send_failed');
      return sent;
    } catch (error) {
      console.error('smtp_send_failed', error?.detail || error?.message || String(error));
      throw new Error('email_send_failed');
    } finally {
      if (session) session.close();
    }
  }

  return { configured, send };
}