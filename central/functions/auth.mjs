// App-owned credentials: PBKDF2 server-side, opaque session token in HttpOnly cookie.
// The database stores only digests (session + invite); plaintext never persists or logs.
// Adapted from the Sites application-auth password model.

const PBKDF2_ITERATIONS = 600000;
const KEY_BITS = 256;
const SALT_BYTES = 16;
const TOKEN_BYTES = 32;
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
// Sessão do APK vive mais: o aparelho fica na mão do sócio e o token mora em armazenamento criptografado.
const APP_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_COOKIE_HEADER = 8192;
const MAX_AUTH_HEADER = 512;
const LIMITS = {
  login: { maxAttempts: 10, windowMs: 15 * 60 * 1000 },
  invite: { maxAttempts: 10, windowMs: 15 * 60 * 1000 },
  bootstrap: { maxAttempts: 5, windowMs: 60 * 60 * 1000 },
};
const MAX_CAS_ATTEMPTS = 24;
const DUMMY_SALT = new Uint8Array(SALT_BYTES);
const DUMMY_EXPECTED = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';
const encoder = new TextEncoder();

const toBase64 = bytes => { let b = ''; for (const byte of bytes) b += String.fromCharCode(byte); return btoa(b); };
const fromBase64 = text => { const b = atob(text); const out = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i); return out; };

async function derive(password, salt, iterations) {
  const material = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations, hash: 'SHA-256' }, material, KEY_BITS);
  return new Uint8Array(bits);
}

function timingSafeEqual(left, right) {
  if (left.length !== right.length) return false;
  let diff = 0;
  for (let i = 0; i < left.length; i++) diff |= left.charCodeAt(i) ^ right.charCodeAt(i);
  return diff === 0;
}

export function createAuth({ db, fail }) {
  const rows = result => { if (result.error) fail(result.error.code, result.error.status); return result.data; };
  const iso = ms => new Date(ms).toISOString();

  async function sha256Hex(text) {
    const digest = await crypto.subtle.digest('SHA-256', encoder.encode(text));
    return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
  }

  function newToken() {
    const bytes = new Uint8Array(TOKEN_BYTES);
    crypto.getRandomValues(bytes);
    return toBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  async function hashPassword(password) {
    const salt = new Uint8Array(SALT_BYTES);
    crypto.getRandomValues(salt);
    const derived = await derive(password, salt, PBKDF2_ITERATIONS);
    return { salt: toBase64(salt), hash: toBase64(derived), iterations: PBKDF2_ITERATIONS };
  }

  async function verifyPassword(password, record) {
    const iterations = Number.isSafeInteger(record?.iterations) ? record.iterations : PBKDF2_ITERATIONS;
    if (typeof record?.salt !== 'string' || typeof record?.hash !== 'string') return false;
    let salt;
    try { salt = fromBase64(record.salt); } catch { return false; }
    return timingSafeEqual(toBase64(await derive(password, salt, iterations)), record.hash);
  }

  async function verifyDummy(password) {
    return timingSafeEqual(toBase64(await derive(password, DUMMY_SALT, PBKDF2_ITERATIONS)), DUMMY_EXPECTED);
  }

  // __Host- prefix requires Secure; loopback dev runs over http and uses the bare name.
  const cookieName = request => (new URL(request.url).protocol === 'https:' ? '__Host-app_auth.session' : 'app_auth.session');
  const sessionCookie = (request, token, maxAgeSeconds) =>
    `${cookieName(request)}=${token}; Path=/; HttpOnly;${new URL(request.url).protocol === 'https:' ? ' Secure;' : ''} SameSite=Lax; Max-Age=${maxAgeSeconds}`;
  const clearSessionCookie = request =>
    `${cookieName(request)}=; Path=/; HttpOnly;${new URL(request.url).protocol === 'https:' ? ' Secure;' : ''} SameSite=Lax; Max-Age=0`;

  function tokenFrom(request) {
    const header = request.headers.get('cookie') ?? '';
    if (!header) return bearerFrom(request);
    if (header.length > MAX_COOKIE_HEADER) fail('invalid_credentials', 400);
    const name = cookieName(request);
    const values = [];
    for (const part of header.split(';')) {
      const trimmed = part.trim();
      const at = trimmed.indexOf('=');
      if (at < 1) continue;
      if (trimmed.slice(0, at).trim() === name) values.push(trimmed.slice(at + 1));
    }
    if (values.length === 0) return bearerFrom(request);
    if (values.length > 1) fail('invalid_credentials', 400);
    const token = values[0];
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) fail('invalid_credentials', 400);
    return token;
  }

  // O token do APK vem no header: o cookie __Host-+SameSite=Lax não sai da origem https://localhost do WebView.
  // Header que não é token de aparelho é ignorado (o fluxo web continua caindo em 401 login_required).
  function bearerFrom(request) {
    const header = request.headers.get('authorization') ?? '';
    if (header.length > MAX_AUTH_HEADER) return null;
    return /^Bearer ([A-Za-z0-9_-]{43})$/.exec(header)?.[1] ?? null;
  }

  async function createSession(userId, now = Date.now(), client = 'web') {
    const ttl = client === 'apk' ? APP_SESSION_TTL_MS : SESSION_TTL_MS;
    const token = newToken();
    const digest = await sha256Hex(token);
    const expiresAt = iso(now + ttl);
    const created = rows(await db.from('sessions').insertIfAbsent({
      token_digest: digest, user_id: userId, client, created_at: iso(now), expires_at: expiresAt,
    }, { onConflict: 'token_digest' }).select('token_digest'));
    if (created.length !== 1) fail('session_unavailable', 503);
    return { token, digest, expiresAt, client, maxAge: Math.floor(ttl / 1000) };
  }

  async function validateSession(request, now = Date.now()) {
    const token = tokenFrom(request);
    if (!token) return { state: 'missing', session: null };
    const digest = await sha256Hex(token);
    const found = rows(await db.from('sessions').select('token_digest,user_id,expires_at,revoked_at,client').eq('token_digest', digest).limit(1));
    if (found.length !== 1) return { state: 'invalid', session: null };
    const row = found[0];
    if (row.token_digest !== digest || typeof row.user_id !== 'string') return { state: 'invalid', session: null };
    if (row.revoked_at != null) return { state: 'invalid', session: null };
    const expiresAt = Date.parse(row.expires_at);
    if (!Number.isFinite(expiresAt) || expiresAt <= now) return { state: 'invalid', session: null };
    return { state: 'valid', session: { digest, userId: row.user_id, expiresAt, client: row.client === 'apk' ? 'apk' : 'web' } };
  }

  async function revokeSession(digest, now = Date.now()) {
    rows(await db.from('sessions').update({ revoked_at: iso(now) }).eq('token_digest', digest).select('token_digest'));
  }

  async function revokeUserSessions(userId, now = Date.now()) {
    rows(await db.from('sessions').update({ revoked_at: iso(now) }).eq('user_id', userId));
  }

  async function deleteUserSessions(userId) {
    rows(await db.from('sessions').delete().eq('user_id', userId));
  }

  async function newInvite(now = Date.now()) {
    const token = newToken();
    return { token, digest: await sha256Hex(token), expires: iso(now + INVITE_TTL_MS) };
  }

  const clientKey = request => (request.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || 'local';

  // Fixed-window CAS limiter: predicates make each write atomic; bounded retries fail closed.
  async function consume(scope, key, now = Date.now()) {
    const limit = LIMITS[scope];
    if (!limit) fail('limiter_unavailable', 503);
    const bucket = `${scope}:${key}`;
    for (let attempt = 0; attempt < MAX_CAS_ATTEMPTS; attempt++) {
      const found = rows(await db.from('auth_limiter').select('key,window_started_at,attempt_count').eq('key', bucket).limit(1));
      if (found.length === 0) {
        const inserted = rows(await db.from('auth_limiter').insertIfAbsent({ key: bucket, window_started_at: iso(now), attempt_count: 1 }, { onConflict: 'key' }).select('key'));
        if (inserted.length === 1) return;
        continue;
      }
      const row = found[0];
      const startedAt = Date.parse(row.window_started_at);
      const count = row.attempt_count;
      if (!Number.isFinite(startedAt) || !Number.isSafeInteger(count) || count < 0) fail('limiter_unavailable', 503);
      if (now - startedAt >= limit.windowMs) {
        const reset = rows(await db.from('auth_limiter').update({ window_started_at: iso(now), attempt_count: 1 }).eq('key', bucket).eq('window_started_at', row.window_started_at).select('key'));
        if (reset.length === 1) return;
        continue;
      }
      if (count >= limit.maxAttempts) fail('rate_limited', 429);
      const incremented = rows(await db.from('auth_limiter').update({ attempt_count: count + 1 }).eq('key', bucket).eq('window_started_at', row.window_started_at).eq('attempt_count', count).select('key'));
      if (incremented.length === 1) return;
    }
    fail('limiter_busy', 503);
  }

  function email(value) {
    if (typeof value !== 'string') fail('invalid_email', 400);
    const t = value.trim().toLowerCase();
    if (t.length > 160 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t)) fail('invalid_email', 400);
    return t;
  }

  function password(value) {
    if (typeof value !== 'string' || value.length < 8 || value.length > 128) fail('weak_password', 400);
    return value;
  }

  return {
    sha256Hex, hashPassword, verifyPassword, verifyDummy,
    sessionCookie, clearSessionCookie, createSession, validateSession, revokeSession, revokeUserSessions, deleteUserSessions,
    newInvite, clientKey, consume, email, password,
    sessionMaxAge: Math.floor(SESSION_TTL_MS / 1000),
  };
}