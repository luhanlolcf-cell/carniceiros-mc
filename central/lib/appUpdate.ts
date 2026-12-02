// Hot-update do bundle: o manifesto vem do próprio site (rota autenticada) e o pacote é aplicado pelo plugin nativo.
import { requestBackend } from '@/api';
import { absoluteSiteUrl, bundleBuild, isNativeApp } from '@/lib/device';

export type AppUpdate = { build: number; versionName: string; sizeBytes: number; notes: string | null; url: string; sha256: string };

type UpdaterPlugin = {
  state?: () => Promise<{ pending?: number; confirmed?: number }>;
  install?: (options: { url: string; sha256: string; build: number }) => Promise<{ ok?: boolean; skipped?: boolean }>;
  apply?: () => Promise<{ ok?: boolean }>;
  confirm?: () => Promise<unknown>;
};

// O hot-update só existe quando o bundle é servido de dentro do APK (https://localhost).
// Com server.url o app carrega o próprio site, então a origem já é a do site e não há pacote para trocar.
const bundleServedLocally = (): boolean => {
  try { return /^https?:\/\/localhost(:\d+)?$/.test(globalThis.location?.origin ?? ''); } catch { return false; }
};

const updater = (): UpdaterPlugin | null => {
  if (!isNativeApp() || !bundleServedLocally()) return null;
  const plugins = (globalThis as { Capacitor?: { Plugins?: Record<string, UpdaterPlugin | undefined> } }).Capacitor?.Plugins;
  return plugins?.AppUpdater ?? null;
};

// Avisa o nativo que este bundle abriu e renderizou: sem isso ele volta para a versão anterior.
export async function confirmBoot(): Promise<void> {
  try { await updater()?.confirm?.(); } catch { /* plugin ausente: o APK segue no bundle embutido */ }
}

export function nativeUpdaterReady(): boolean {
  const plugin = updater();
  return typeof plugin?.install === 'function' && typeof plugin?.apply === 'function';
}

export async function checkAppUpdate(): Promise<AppUpdate | null> {
  if (!nativeUpdaterReady()) return null;
  const manifest = await requestBackend(`/api/app/version?build=${bundleBuild()}`);
  if (!manifest?.available || !Number.isSafeInteger(manifest.build)) return null;
  const url = absoluteSiteUrl(typeof manifest.download?.signedUrl === 'string' ? manifest.download.signedUrl : '');
  const sha256 = typeof manifest.sha256 === 'string' ? manifest.sha256 : '';
  if (!url.startsWith('https://') || sha256.length !== 64) return null;
  return {
    build: manifest.build as number,
    versionName: String(manifest.version_name ?? manifest.build),
    sizeBytes: Number(manifest.size_bytes) || 0,
    notes: typeof manifest.notes === 'string' ? manifest.notes : null,
    url, sha256,
  };
}

// Baixa e verifica o pacote; a troca de diretório é decidida pela interface (evita recarregar no meio de uma ata).
export async function downloadAppUpdate(update: AppUpdate): Promise<void> {
  const result = await updater()?.install?.({ url: update.url, sha256: update.sha256, build: update.build });
  if (result?.ok !== true) throw new Error('bundle_install_failed');
}

export async function applyAppUpdate(): Promise<void> {
  const result = await updater()?.apply?.();
  if (result?.ok !== true) throw new Error('bundle_apply_failed');
}
