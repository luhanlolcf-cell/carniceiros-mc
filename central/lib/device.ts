// Camada do aparelho (APK Capacitor): o bundle roda em https://localhost quando embutido, então a API
// precisa de URL absoluta e a sessão vira token do aparelho (o cookie __Host- do site não atravessa a origem).
const SITE_ORIGIN_FALLBACK = 'https://carniceirosmotoclube.com.br';

type CapacitorLike = {
  isNativePlatform?: () => boolean;
  Plugins?: Record<string, { load?: () => Promise<{ token?: string | null }>; save?: (token: string) => Promise<void>; clear?: () => Promise<void> } | undefined>;
};

const cap = (): CapacitorLike | undefined => (globalThis as { Capacitor?: CapacitorLike }).Capacitor;

export function isNativeApp(): boolean {
  try { return cap()?.isNativePlatform?.() === true; } catch { return false; }
}

// Atalho instalado na tela inicial: iOS expõe navigator.standalone, Android/Chrome expõe display-mode.
export function isStandalone(): boolean {
  try {
    if ((navigator as { standalone?: boolean }).standalone === true) return true;
    return window.matchMedia('(display-mode: standalone)').matches || window.matchMedia('(display-mode: fullscreen)').matches;
  } catch { return false; }
}

export type DeviceKind = 'iphone' | 'android' | 'desktop';

export function platform(): DeviceKind {
  try {
    const ua = navigator.userAgent;
    // iPadOS se apresenta como "Macintosh": só os pontos de toque denunciam que é iPhone/iPad.
    if (/iPhone|iPad|iPod/.test(ua)) return 'iphone';
    if (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) return 'iphone';
    if (/Android/.test(ua)) return 'android';
    return 'desktop';
  } catch { return 'desktop'; }
}

// Build do bundle em execução: o hot-update compara com o manifesto publicado no site.
export function bundleBuild(): number {
  const value = Number.parseInt(typeof __APP_BUILD__ === 'string' ? __APP_BUILD__ : '0', 10);
  return Number.isSafeInteger(value) && value > 0 ? value : 0;
}

export function siteOrigin(): string {
  const configured = import.meta.env.VITE_SITE_URL;
  const value = typeof configured === 'string' ? configured.trim() : '';
  // server.url faz a página nascer do próprio site: seguir a origem atual mantém APK e API no mesmo host
  // (o gateway do Sites recusa escrita de outra origem) e sobrevive a troca de hospedagem sem recompilar.
  let here = '';
  try { here = /^https:\/\/(?!localhost)/.test(globalThis.location?.origin ?? '') ? globalThis.location.origin : ''; } catch { here = ''; }
  return (value || here || SITE_ORIGIN_FALLBACK).replace(/\/+$/, '');
}

// O token mora no cofre nativo (Keystore); a página só o mantém em memória durante a execução.
let token: string | null = null;
const vault = () => (isNativeApp() ? cap()?.Plugins?.DeviceVault : undefined);

async function vaultCall<T>(run: (v: NonNullable<ReturnType<typeof vault>>) => Promise<T>, fallback: T): Promise<T> {
  const plugin = vault();
  if (!plugin) return fallback;
  try { return await run(plugin); } catch { return fallback; }
}

export function deviceToken(): string | null { return token; }

export async function restoreDeviceToken(): Promise<string | null> {
  if (!isNativeApp()) return null;
  token = await vaultCall(v => v.load?.().then(r => r?.token ?? null) ?? Promise.resolve(null), null);
  return token;
}

export async function saveDeviceToken(value: string): Promise<void> {
  token = value;
  await vaultCall(v => v.save?.(value) ?? Promise.resolve(), undefined);
}

export async function clearDeviceToken(): Promise<void> {
  token = null;
  await vaultCall(v => v.clear?.() ?? Promise.resolve(), undefined);
}

// Caminho do Function sempre absoluto dentro do app: URL relativa resolveria em https://localhost.
export function appUrl(path: string): string {
  return `${isNativeApp() ? siteOrigin() : ''}/functions/v1/app${path}`;
}

export function absoluteSiteUrl(path: string): string {
  if (!path.startsWith('/')) return path;
  return isNativeApp() ? `${siteOrigin()}${path}` : path;
}
