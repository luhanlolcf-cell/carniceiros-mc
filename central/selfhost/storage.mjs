import { createHmac, createHash, randomUUID } from 'node:crypto';
import { createReadStream, statSync } from 'node:fs';
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { dirname, join, resolve, sep } from 'node:path';
import { BackendError } from './context.mjs';

const SEGMENT = /^[A-Za-z0-9][A-Za-z0-9._ -]{0,200}$/;
const BUCKET = /^[A-Za-z0-9._-]{1,64}$/;
const STREAM_FROM = 2 * 1024 * 1024;

// O caminho do objeto nunca vem do cliente: é montado pelo routes e só aqui vira endereço de disco.
function safeJoin(root, bucket, path) {
  const clean = String(path ?? '').normalize('NFC');
  if (!clean || clean.length > 512 || clean.includes('\\')) throw new BackendError('invalid_object_path', 400);
  const parts = clean.split('/');
  if (parts.some(part => !SEGMENT.test(part))) throw new BackendError('invalid_object_path', 400);
  const base = join(root, bucket);
  const full = resolve(base, ...parts);
  if (full !== base && !full.startsWith(base + sep)) throw new BackendError('invalid_object_path', 400);
  return { base, full };
}

const metaPath = (root, bucket, path) => join(root, '.meta', `${createHash('sha256').update(`${bucket}/${path}`).digest('hex')}.json`);

export function createStorageClient({
  root,
  bucket = 'app',
  key,
  maxBytes = 64 * 1024 * 1024,
  publicPrefix = '/storage/v1',
  defaultTtlSeconds = 120,
} = {}) {
  if (!root) throw new Error('STORAGE_ROOT ausente');
  if (!BUCKET.test(bucket)) throw new Error('bucket inválido');
  const secret = key ?? randomUUID();

  const signature = (operation, path, expires) => createHmac('sha256', secret)
    .update(`${operation}\n${bucket}/${path}\n${expires}`).digest('base64url');

  async function readMeta(path) {
    try { return JSON.parse(await readFile(metaPath(root, bucket, path), 'utf8')); } catch { return null; }
  }
  async function writeMeta(path, meta) {
    const target = metaPath(root, bucket, path);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, JSON.stringify(meta), 'utf8');
  }
  async function put(path, bytes, type) {
    const { full } = safeJoin(root, bucket, path);
    await mkdir(dirname(full), { recursive: true });
    const tmp = `${full}.${randomUUID()}.part`;
    await writeFile(tmp, bytes);
    await rename(tmp, full);
    await writeMeta(path, { type, size: bytes.byteLength, updated_at: new Date().toISOString() });
  }

  const client = {
    bucket,
    async createSignedUploadUrl(path, options = {}) {
      const upsert = options?.upsert === true;
      const expires = Date.now() + defaultTtlSeconds * 1000;
      const token = `v1.${expires}.${signature(upsert ? 'upsert' : 'upload', path, expires)}`;
      return {
        signedUrl: `${publicPrefix}/object/upload/sign/${bucket}/${path}?token=${token}${upsert ? '&upsert=1' : ''}`,
        expiresAt: new Date(expires).toISOString(),
      };
    },
    async createSignedUrl(path, seconds = defaultTtlSeconds) {
      const ttl = Math.min(Math.max(Number(seconds) || defaultTtlSeconds, 5), 3600) * 1000;
      const expires = Date.now() + ttl;
      return { signedUrl: `${publicPrefix}/object/sign/${bucket}/${path}?token=v1.${expires}.${signature('download', path, expires)}` };
    },
    async download(path) {
      const { full } = safeJoin(root, bucket, path);
      const meta = await readMeta(path);
      let size;
      try { size = (await stat(full)).size; } catch { throw new BackendError('storage_object_not_found', 404); }
      const headers = {
        'content-type': meta?.type ?? 'application/octet-stream',
        'content-length': String(size),
        'cache-control': 'private, max-age=300',
      };
      // Pacote do APK se lido inteiro estouraria a RAM da máquina; o resto cabe e continua simples.
      const body = size > STREAM_FROM ? Readable.toWeb(createReadStream(full)) : new Uint8Array(await readFile(full));
      return new Response(body, { headers });
    },
    async head(path) {
      const { full } = safeJoin(root, bucket, path);
      try { const info = await stat(full); return { size: info.size, mtime: info.mtime.toISOString() }; } catch { return null; }
    },
    async remove(paths) {
      const list = Array.isArray(paths) ? paths : [paths];
      for (const path of list) {
        const { full } = safeJoin(root, bucket, path);
        await rm(full, { force: true });
        await rm(metaPath(root, bucket, path), { force: true }).catch(() => {});
      }
      return { ok: true, removed: list.length };
    },
    // Transporte do objeto assinado: mesmo formato de URL que o cliente já valida em api.ts (signedPath).
    async transfer(request) {
      const url = new URL(request.url);
      const parts = url.pathname.slice(publicPrefix.length).replace(/^\//, '').split('/');
      const upload = parts[0] === 'object' && parts[1] === 'upload' && parts[2] === 'sign';
      const download = parts[0] === 'object' && parts[1] === 'sign';
      if (!upload && !download) throw new BackendError('not_found', 404);
      if (parts[upload ? 3 : 2] !== bucket) throw new BackendError('invalid_object_path', 400);
      const path = parts.slice(upload ? 4 : 3).filter(Boolean).join('/');
      if (!path) throw new BackendError('invalid_object_path', 400);
      const operation = download ? 'download' : (url.searchParams.get('upsert') === '1' ? 'upsert' : 'upload');
      const [, expires, digest] = String(url.searchParams.get('token') ?? '').split('.');
      if (!expires || Number(expires) < Date.now() || digest !== signature(operation, path, Number(expires))) {
        throw new BackendError('signature_expired', 403);
      }
      if (operation === 'download') {
        if (request.method !== 'GET' && request.method !== 'HEAD') throw new BackendError('method_not_allowed', 405);
        return await client.download(path);
      }
      if (request.method !== 'PUT') throw new BackendError('method_not_allowed', 405);
      if (operation !== 'upsert' && (await client.head(path))) throw new BackendError('object_exists', 409);
      const declared = Number(request.headers.get('content-length') ?? 0);
      if (declared > maxBytes) throw new BackendError('payload_too_large', 413);
      const bytes = new Uint8Array(await request.arrayBuffer());
      if (bytes.length > maxBytes) throw new BackendError('payload_too_large', 413);
      if (!bytes.length) throw new BackendError('empty_object', 400);
      await put(path, bytes, request.headers.get('content-type') ?? 'application/octet-stream');
      return Response.json({ ok: true });
    },
    // Entrada do dump vindo da nuvem Qoder: grava sem passar por URL assinada.
    async importObject(path, bytes, type) {
      await put(path, bytes, type);
      return { ok: true, size: bytes.length };
    },
    diskUsage() {
      try { return statSync(join(root, bucket)).isDirectory(); } catch { return false; }
    },
  };
  return client;
}
