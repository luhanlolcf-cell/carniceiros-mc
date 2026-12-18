import { randomUUID } from 'node:crypto';

export class BackendError extends Error {
  constructor(code, status) {
    super(String(code));
    this.name = 'BackendError';
    this.code = String(code);
    this.status = Number(status) || 500;
  }
}

// Na nuvem da Qoder o contexto traz a identidade do dono do site; aqui só há identidade durante a instalação.
export function createSiteContext(request, { owner = null } = {}) {
  const url = new URL(request.url);
  return {
    request,
    requestId: request.headers.get('x-request-id') ?? randomUUID(),
    user: owner,
    site: { origin: url.origin },
  };
}

export function requireUser(ctx) {
  if (!ctx?.user) throw new BackendError('login_required', 401);
  return ctx.user;
}

export function errorResponse(error, requestId) {
  const known = error instanceof BackendError;
  const status = known ? error.status : 500;
  if (!known) console.error('unhandled', error?.stack ?? error);
  return Response.json(
    { error: known ? error.code : 'internal_error', ...(requestId ? { request_id: requestId } : {}) },
    { status, headers: { 'cache-control': 'no-store' } },
  );
}
