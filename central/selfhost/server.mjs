import './deno-shim.mjs';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createDbBackend } from './db.mjs';
import { createStorageClient } from './storage.mjs';
import { createRuntimeAI } from './ai.mjs';
import { createApkSource } from './apk.mjs';
import { BackendError, createSiteContext, errorResponse, requireUser } from './context.mjs';
import { createTestKit } from './testkit.mjs';
import { application } from '../functions/routes.mjs';
import { createResendTransport, createSmtpTransport } from '../functions/email.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));
const env = process.env;
const schemaName = env.PGSCHEMA ?? 'app';
const int = (name, value) => (env[name] ? Number(env[name]) || value : value);
const originOf = () => {
  const url = new URL(env.PUBLIC_ORIGIN ?? 'http://127.0.0.1:8787');
  return url.origin;
};

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.map': 'application/json',
  '.zip': 'application/zip', '.txt': 'text/plain; charset=utf-8',
};

const MAX_BODY = int('MAX_BODY_BYTES', 8 * 1024 * 1024);
// Os mesmos dois allowlists do gateway publicado: o WebView nativo declara https://localhost de propósito.
const NATIVE_ORIGINS = new Set(['https://localhost', 'http://localhost']);
const FUNCTION_PREFIX = /^\/(functions\/v1\/)?(app|app-d[0-9a-f]{32})(\/|$)/;

async function readBody(incoming) {
  const chunks = [];
  let size = 0;
  for await (const chunk of incoming) {
    size += chunk.length;
    if (size > MAX_BODY) throw new BackendError('payload_too_large', 413);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

function staticHeaders(pathname, type) {
  if (pathname.endsWith('/sw.js') || pathname.endsWith('sw.js') || pathname.endsWith('index.html')) return { 'cache-control': 'no-store' };
  if (pathname.startsWith('/assets/') && /-[A-Za-z0-9_-]{8}\.[a-z0-9]+$/.test(pathname)) return { 'cache-control': 'public, max-age=31536000, immutable' };
  return { 'cache-control': 'public, max-age=300' };
}

export async function createApp({ quiet = false } = {}) {
  const connectionString = env.DATABASE_URL;
  if (!connectionString) throw new Error('DATABASE_URL ausente');
  const backend = await createDbBackend({
    connectionString,
    schema: schemaName,
    max: int('PG_POOL_MAX', 4),
    statementTimeoutMs: int('PG_STATEMENT_TIMEOUT_MS', 8000),
  });
  const storage = createStorageClient({
    root: env.STORAGE_ROOT ?? resolve(here, '..', '.storage-selfhost'),
    bucket: env.STORAGE_BUCKET ?? 'app',
    key: env.STORAGE_KEY,
    maxBytes: int('STORAGE_MAX_BYTES', 64 * 1024 * 1024),
  });
  const smtp = createSmtpTransport({
    getUser: () => env.GMAIL_USER,
    getPass: () => env.GMAIL_APP_PASSWORD,
    getDisplayName: () => env.MAIL_DISPLAY_NAME ?? 'Carniceiros MC',
  });
  const resend = createResendTransport({
    getToken: () => env.RESEND_API_KEY,
    getFrom: () => env.EMAIL_FROM,
  });
  const email = {
    configured: () => smtp.configured() || resend.configured(),
    send: messages => (smtp.configured() ? smtp.send(messages) : resend.send(messages)),
  };
  const ai = createRuntimeAI({
    mode: env.AI_MODE ?? 'off',
    endpoint: env.SITES_BRIDGE_URL,
    token: env.SITES_BRIDGE_TOKEN,
  });
  // O cadastro inicial só existe enquanto o site não tem conta: depois o routes fecha sozinho em 409.
  const owner = env.ALLOW_BOOTSTRAP === '1' ? { id: env.OWNER_ID ?? 'local-a' } : null;
  const apk = createApkSource({ endpoint: env.APK_RELEASES_URL });
  const kit = env.TEST_CONTROLS === '1' ? createTestKit({ pool: backend.pool, schema: schemaName, ai }) : null;
  const handle = application({
    db: backend.db, storage, email: kit ? kit.email : email, ai: kit ? kit.ai : ai, apk: kit ? kit.apk : apk, requireUser, BackendError,
  });
  const staticRoot = resolve(env.STATIC_ROOT ?? resolve(here, '..', 'dist'));

  const serveStatic = async pathname => {
    const relative = pathname === '/' ? 'index.html' : decodeURIComponent(pathname.replace(/^\/+/, ''));
    const full = resolve(staticRoot, relative);
    if (full !== staticRoot && !full.startsWith(staticRoot + sep)) return null;
    let bytes;
    try { bytes = await readFile(full); } catch {
      if (extname(relative)) return null;
      try { bytes = await readFile(join(staticRoot, 'index.html')); } catch { return null; }
      return new Response(bytes, { headers: { 'content-type': MIME['.html'], ...staticHeaders('/index.html') } });
    }
    const type = MIME[extname(full).toLowerCase()] ?? 'application/octet-stream';
    return new Response(bytes, { headers: { 'content-type': type, ...staticHeaders(pathname, type) } });
  };

  const dispatch = async request => {
    const url = new URL(request.url);
    if (url.pathname === '/healthz') return Response.json({ ok: true, up: Math.round(process.uptime()) });
    if (kit && url.pathname === '/__local/emails' && request.method === 'GET') return kit.emails();
    if (kit && url.pathname === '/__local/control' && request.method === 'POST') return await kit.control(await request.json());
    // Sem a harness ativa esses caminhos cairiam no fallback do SPA e devolveriam index.html com 200, o que parece um controle aberto.
    if (url.pathname.startsWith('/__local/')) throw new BackendError('not_found', 404);
    if (url.pathname.startsWith('/storage/v1/')) return await storage.transfer(request);
    if (FUNCTION_PREFIX.test(url.pathname)) {
      if (kit) await kit.before({ pathname: url.pathname, method: request.method });
      return await handle(createSiteContext(request, { owner }));
    }
    const staticResponse = await serveStatic(url.pathname);
    if (staticResponse) return staticResponse;
    throw new BackendError('not_found', 404);
  };

  const server = createServer(async (incoming, outgoing) => {
    const started = Date.now();
    let response;
    try {
      const host = incoming.headers.host ?? '127.0.0.1';
      // Atrás do proxy, a origem canônica é https: sem isto o cookie __Host- e a comparação de origem
      // nasceriam em http:// e o login não fixa sessão.
      const proto = incoming.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http';
      const url = new URL(incoming.url ?? '/', `${proto}://${host}`);
      if (env.ALLOWED_HOST && url.hostname !== new URL(env.ALLOWED_HOST).hostname) {
        // O cookie __Host- só vale na origem canônica: responder fora dela escondiria um mau-configuração.
        if (!['127.0.0.1', 'localhost'].includes(url.hostname)) throw new BackendError('invalid_host', 403);
      }
      const origin = incoming.headers.origin;
      const sameOrigin = origin && !NATIVE_ORIGINS.has(origin) && origin !== url.origin;
      if (sameOrigin && !['GET', 'HEAD', 'OPTIONS'].includes(incoming.method)) throw new BackendError('invalid_origin', 403);
      const body = ['GET', 'HEAD'].includes(incoming.method) ? undefined : await readBody(incoming);
      const request = new Request(url, {
        method: incoming.method,
        headers: incoming.headers,
        ...(body === undefined ? {} : { body }),
      });
      response = await dispatch(request);
    } catch (error) {
      response = errorResponse(error, undefined);
    }
    const headers = Object.fromEntries(response.headers);
    if (!headers['cache-control']) headers['cache-control'] = 'no-store';
    if (!headers['x-app']) headers['x-app'] = 'carniceiros-selfhost';
    outgoing.writeHead(response.status, headers);
    if (response.body) Readable.fromWeb(response.body).pipe(outgoing);
    else outgoing.end();
    // Só o caminho, nunca a query: link de convite e URL assinada de arquivo carregam token.
    if (!quiet) console.log(`${incoming.method} ${String(incoming.url ?? '/').split('?')[0]} ${response.status} ${Date.now() - started}ms`);
  });

  return { server, storage, backend, origin: originOf(), close: () => new Promise(resolveClose => server.close(() => backend.close().then(resolveClose))) };
}

const invokedDirectly = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) {
  const app = await createApp();
  const port = int('PORT', 8787);
  await new Promise((listenResolve, listenReject) => {
    app.server.once('error', listenReject);
    app.server.listen(port, env.HOST ?? '127.0.0.1', listenResolve);
  });
  console.log(`backend auto-hospedado em http://${env.HOST ?? '127.0.0.1'}:${port} (AI_MODE=${process.env.AI_MODE ?? 'off'})`);
  const stop = async () => { await app.close(); process.exit(0); };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
}
