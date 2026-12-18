import { BackendError } from './context.mjs';

// O mesmo repositório que o Actions usa para assinar e publicar o APK (a release mais nova).
const DEFAULT_ENDPOINT = 'https://api.github.com/repos/luhanlolcf-cell/carniceiros-mc/releases/latest';
const CACHE_MS = 10 * 60 * 1000;

// O instalador do app não pode ter um link gravado na compilação: toda release mudaria o número da versão.
// Aqui a caixa consulta o repositório público e guarda a resposta um tempo, então publicar o APK
// pelo CI já basta para o botão passar a apontar para a versão nova, sem recompilar nada.
export function createApkSource({ endpoint = DEFAULT_ENDPOINT, timeoutMs = 8_000, cacheMs = CACHE_MS } = {}) {
  let cached = null;
  let cachedAt = 0;

  const read = async () => {
    let body;
    try {
      const response = await fetch(endpoint, {
        headers: { accept: 'application/vnd.github+json', 'user-agent': 'carniceiros-mc-installer' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!response.ok) throw new BackendError('apk_unavailable', 503);
      body = await response.json();
    } catch (error) {
      if (error instanceof BackendError) throw error;
      throw new BackendError('apk_unavailable', 503);
    }
    const assets = (Array.isArray(body?.assets) ? body.assets : []).filter(a => String(a?.name ?? '').toLowerCase().endsWith('.apk'));
    // O artefato de nome fixo é o mesmo da release versionada; ele dá um arquivo conhecido no aparelho.
    const asset = assets.find(a => a?.name === 'Carniceiros-MC.apk') ?? assets[0] ?? null;
    const url = typeof asset?.browser_download_url === 'string' ? asset.browser_download_url : '';
    if (!url.startsWith('https://github.com/')) throw new BackendError('apk_unavailable', 503);
    return {
      version_name: String(body?.tag_name ?? '').replace(/^v/i, '') || null,
      size_bytes: Number(asset?.size) || 0,
      published_at: typeof body?.published_at === 'string' ? body.published_at : null,
      url,
    };
  };

  return {
    async latest() {
      if (cached && Date.now() - cachedAt < cacheMs) return cached;
      const release = await read();
      cached = release;
      cachedAt = Date.now();
      return release;
    },
  };
}
