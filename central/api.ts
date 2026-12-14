import { absoluteSiteUrl, appUrl, clearDeviceToken, deviceToken, isNativeApp } from '@/lib/device';

export class RequestError extends Error {
  constructor(public code: string, public status = 0, public uncertain = false) { super(code); this.name = 'RequestError'; }
}

// No APK a sessão vai no header: o cookie do site não existe na origem do WebView.
function authHeaders(extra?: Record<string, string>): Record<string, string> {
  const token = deviceToken();
  return { ...(isNativeApp() && token ? { authorization: `Bearer ${token}` } : {}), ...(extra || {}) };
}

export async function requestBackend(path: string, init?: RequestInit): Promise<any> {
  let response: Response;
  try {
    response = await fetch(appUrl(path), {
      ...init,
      headers: { ...(init?.headers as Record<string, string> | undefined), ...authHeaders() },
      credentials: 'same-origin',
      signal: init?.signal ?? AbortSignal.timeout(20_000),
    });
  } catch { throw new RequestError('network_error', 0, true); }
  let body: any;
  try { body = await response.json(); } catch { throw new RequestError('invalid_response', response.status, true); }
  // Token morto (revogado ou expirado) não volta a ser enviado: o app cai na tela de login.
  if (response.status === 401 && isNativeApp() && deviceToken()) await clearDeviceToken();
  if (!response.ok) throw new RequestError(typeof body?.error === 'string' ? body.error : 'request_failed', response.status, response.status >= 500 || response.status === 408);
  return body;
}

export function jsonInit(method: string, body: unknown, extra?: Record<string, string>): RequestInit {
  return { method, headers: { 'content-type': 'application/json', ...authHeaders(extra) }, body: JSON.stringify(body) };
}

// URL absoluta-relativa para usar em <img> e downloads: mesmos cookies e mesmo prefixo do fetch.
export function backendUrl(path: string): string {
  return appUrl(path);
}

export function signedPath(value: unknown): string {
  const path = (value as { signedUrl?: unknown })?.signedUrl;
  if (typeof path !== 'string' || !path.startsWith('/storage/v1/') || /[\\\r\n]/.test(path)) throw new RequestError('invalid_response', 0, true);
  return path;
}

// Download de anexo (comprovante): o path já vem de backendUrl, então mesmos cookies e mesmo prefixo.
export async function fetchBlob(path: string): Promise<Blob> {
  let response: Response;
  try {
    response = await fetch(absoluteSiteUrl(path), { credentials: 'same-origin', headers: authHeaders(), signal: AbortSignal.timeout(30_000) });
  } catch { throw new RequestError('network_error', 0, true); }
  if (response.status === 401 && isNativeApp() && deviceToken()) await clearDeviceToken();
  if (!response.ok) throw new RequestError(response.status === 404 ? 'not_found' : 'request_failed', response.status);
  return response.blob();
}

export async function uploadToSigned(url: string, blob: Blob): Promise<void> {
  let response: Response;
  try {
    response = await fetch(absoluteSiteUrl(url), { method: 'PUT', credentials: 'same-origin', headers: { 'content-type': blob.type || 'application/octet-stream', ...authHeaders() }, body: blob });
  } catch { throw new RequestError('network_error', 0, true); }
  if (!response.ok) throw new RequestError('invalid_upload', response.status);
}

const MAX_AI_BYTES = 650_000;
export async function compressImage(file: File, options: { maxDim?: number; maxBytes?: number } = {}): Promise<Blob> {
  const bitmap = await createImageBitmap(file).catch(() => null);
  let width: number, height: number, source: CanvasImageSource;
  if (bitmap) { width = bitmap.width; height = bitmap.height; source = bitmap; }
  else {
    const url = URL.createObjectURL(file);
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image(); el.onload = () => resolve(el); el.onerror = () => reject(new RequestError('invalid_upload')); el.src = url;
    });
    width = img.naturalWidth; height = img.naturalHeight; source = img;
    URL.revokeObjectURL(url);
  }
  const maxDim = options.maxDim ?? 1600;
  const maxBytes = options.maxBytes ?? MAX_AI_BYTES;
  let scale = Math.min(1, maxDim / Math.max(width, height));
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new RequestError('invalid_upload');
  const draw = () => {
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  };
  const toBlob = (quality: number) => new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));
  draw();
  for (let quality = 0.85; quality >= 0.5; quality -= 0.1) {
    const blob = await toBlob(quality);
    if (blob && blob.size <= maxBytes) { bitmap?.close?.(); return blob; }
  }
  for (let i = 0; i < 4; i++) {
    scale *= 0.8; draw();
    const blob = await toBlob(0.6);
    if (blob && blob.size <= maxBytes) { bitmap?.close?.(); return blob; }
  }
  bitmap?.close?.();
  throw new RequestError('ai_image_too_large');
}

const MESSAGES: Record<string, string> = {
  login_required: 'Sua sessão expirou ou você ainda não entrou. Faça login para continuar.',
  forbidden: 'Acesso somente leitura: apenas o administrador pode editar.',
  invalid_credentials: 'E-mail ou senha incorretos.',
  invite_pending: 'Conta ainda não ativada: use o link de primeiro acesso.',
  account_blocked: 'Usuário bloqueado. Fale com o administrador do clube.',
  invite_invalid: 'Convite inválido ou expirado. Peça um novo link ao administrador.',
  email_taken: 'Este e-mail já está cadastrado em outro usuário.',
  weak_password: 'A senha precisa ter entre 8 e 128 caracteres.',
  invalid_email: 'Informe um e-mail válido.',
  bootstrap_closed: 'A conta de administrador já foi criada. Entre com e-mail e senha.',
  rate_limited: 'Muitas tentativas em pouco tempo. Aguarde alguns minutos e tente de novo.',
  whatsapp_unavailable: 'Não foi possível enviar ao WhatsApp agora. Tente novamente.',
  whatsapp_not_configured: 'O envio por WhatsApp ainda não foi configurado neste site.',
  resumo_ja_enviado: 'O resumo deste mês já foi enviado ao grupo Contas. Envie novamente para repetir.',
  resumo_enviando: 'Este resumo acabou de ser enviado ou está sendo enviado agora. Se falhou, aguarde algumas horas antes de tentar de novo.',
  email_unavailable: 'Não foi possível enviar os e-mails agora. Tente novamente.',
  email_not_configured: 'O envio por e-mail ainda não foi configurado neste site.',
  no_recipients: 'Nenhum membro ativo com e-mail cadastrado. Cadastre o e-mail dos membros antes de enviar.',
  phone_required: 'Cadastre o telefone do membro (com DDD) para enviar o link por WhatsApp.',
  no_member_link: 'Sua conta não está vinculada a um membro do clube. Peça ao administrador para vincular.',
  account_changed: 'A conta foi trocada. Recarregue os dados para continuar.',
  not_found: 'Este registro não existe mais ou não está acessível para sua conta.',
  invalid_input: 'Confira os campos informados e tente novamente.',
  duplicate_produto: 'Já existe um produto com este nome no estoque. Edite a quantidade do item existente.',
  payload_too_large: 'O conteúdo enviado é grande demais. Reduza e tente de novo.',
  write_conflict: 'Este registro foi alterado em outro lugar. Leia a versão mais recente antes de salvar.',
  idempotency_conflict: 'Não foi possível confirmar a criação anterior. Atualize a lista antes de repetir.',
  invalid_transition: 'Esta ação não é válida para o estado atual da reunião.',
  upload_pending: 'O arquivo ainda não foi confirmado. Verifique o envio antes de continuar.',
  invalid_upload: 'Envie uma imagem JPG, PNG ou WebP de até 2 MB.',
  invalid_receipt: 'Anexe uma foto do recibo (JPG, PNG ou WebP) ou um PDF de até 5 MB.',
  ai_image_too_large: 'A imagem ficou grande demais para a IA. Tente uma foto/PDF mais simples.',
  ai_receipt_unsupported: 'Este comprovante ainda não pode ser lido pela IA. Anexe uma foto nítida do recibo.',
  receipt_preview_failed: 'Não foi possível gerar uma imagem desta nota em PDF. Abra o arquivo e anexe uma foto do recibo.',
  receipt_missing: 'Anexe o comprovante antes de pedir a leitura para a IA.',
  database_unavailable: 'O banco de dados está indisponível no momento. Tente novamente.',
  database_not_configured: 'O serviço de dados ainda não foi configurado.',
  database_credential_rejected: 'O serviço de dados está indisponível. Avise o administrador do site.',
  storage_unavailable: 'O armazenamento de arquivos está indisponível. Tente novamente.',
  network_error: 'A conexão caiu; não foi possível confirmar o resultado desta ação.',
  invalid_response: 'O serviço retornou uma resposta inesperada. Recarregue e tente de novo.',
  ai_not_configured: 'A leitura por IA ainda não foi ativada neste site.',
  ai_service_unavailable: 'A IA está indisponível agora. Tente novamente em instantes.',
  ai_access_denied: 'A IA recusou o acesso. Verifique a configuração do site.',
  ai_rate_limited: 'Muitas leituras em pouco tempo. Aguarde um instante e tente de novo.',
  ai_initialization_pending: 'A IA está sendo preparada. Tente novamente em alguns segundos.',
  ai_initialization_conflict: 'Houve um conflito ao preparar a IA. Tente novamente.',
  ai_model_unavailable: 'Nenhum modelo de IA está disponível no momento.',
  ai_request_too_large: 'O panfleto é grande demais para a IA. Reduza a imagem.',
  request_failed: 'Não foi possível concluir a ação. Tente novamente.',
};

export function message(error: unknown): string {
  const code = error instanceof RequestError ? error.code : '';
  return MESSAGES[code] ?? 'Não foi possível concluir a ação agora. Tente novamente.';
}