import { useEffect, useState, type ReactNode } from 'react';
import { backendUrl, fetchBlob } from '@/api';
import { isNativeApp } from '@/lib/device';
import { cn } from '@/lib/utils';
import { kindHue, initials } from '@/lib/format';
import { Button } from '@/components/ui/button';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';

export function Pill({ hue, children, pulse, className }: { hue: string; children: ReactNode; pulse?: boolean; className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold', className)}
      style={{ borderColor: `color-mix(in srgb, ${hue} 45%, transparent)`, background: `color-mix(in srgb, ${hue} 14%, transparent)`, color: hue }}>
      <span className={cn('size-1.5 rounded-full', pulse && 'live-dot')} style={{ background: hue }} />
      {children}
    </span>
  );
}

export function KindTag({ kind, className }: { kind: string; className?: string }) {
  const hue = kindHue(kind);
  return (
    <span className={cn('inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide', className)}
      style={{ background: `color-mix(in srgb, ${hue} 16%, transparent)`, color: hue }}>
      <span className="size-1.5 rounded-sm" style={{ background: hue }} />{kind}
    </span>
  );
}

export function Avatar({ name, size = 36, hue }: { name: string; size?: number; hue?: string }) {
  const color = hue || 'var(--amber)';
  return (
    <span className="grid shrink-0 place-items-center rounded-full font-display text-sm font-bold"
      style={{ width: size, height: size, fontSize: size * 0.4, color, background: `color-mix(in srgb, ${color} 16%, transparent)`, border: `1px solid color-mix(in srgb, ${color} 40%, transparent)` }}>
      {initials(name)}
    </span>
  );
}

// Foto servida pelo Function (mesma origem, mesma sessão). Sem versão = sem foto: ficam as iniciais.
export function photoSrc(path: string, version?: number | null): string | null {
  return version ? `${path}?v=${version}` : null;
}

// `photo` muda a cada edição do perfil e derruba o cache do navegador.
// No APK o <img> não leva o token do aparelho, então a foto é baixada e virou object URL (cache por versão).
const nativePhotoCache = new Map<string, string>();

function useNativePhotoSrc(photo?: string | null): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!isNativeApp() || !photo) { setUrl(null); return; }
    const cached = nativePhotoCache.get(photo);
    if (cached) { setUrl(cached); return; }
    let ativo = true;
    void fetchBlob(backendUrl(photo))
      .then(blob => {
        const objectUrl = URL.createObjectURL(blob);
        nativePhotoCache.set(photo, objectUrl);
        if (ativo) setUrl(objectUrl); else URL.revokeObjectURL(objectUrl);
      })
      .catch(() => { if (ativo) setUrl(null); });
    return () => { ativo = false; };
  }, [photo]);
  return url;
}

export function UserAvatar({ name, size = 36, hue, photo }: { name: string; size?: number; hue?: string; photo?: string | null }) {
  const [broken, setBroken] = useState<string | null>(null);
  const nativeSrc = useNativePhotoSrc(photo);
  const src = isNativeApp() ? nativeSrc : (photo ? backendUrl(photo) : null);
  if (!src || broken === photo) return <Avatar name={name} size={size} hue={hue} />;
  return (
    <img src={src} alt="" width={size} height={size} onError={() => setBroken(photo ?? null)}
      className="shrink-0 rounded-full border border-white/10 object-cover" style={{ width: size, height: size }} />
  );
}

export function Stat({ label, value, hue, icon }: { label: string; value: ReactNode; hue: string; icon: ReactNode }) {  return (
    <div className="panel ember-border relative overflow-hidden p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="font-display text-4xl leading-none" style={{ color: hue }}>{value}</div>
          <div className="mt-1.5 text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</div>
        </div>
        <span className="grid size-9 place-items-center rounded-lg" style={{ background: `color-mix(in srgb, ${hue} 14%, transparent)`, color: hue }}>{icon}</span>
      </div>
      <div className="pointer-events-none absolute -right-6 -bottom-8 size-24 rounded-full opacity-20 blur-2xl" style={{ background: hue }} />
    </div>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="font-display text-3xl leading-none text-bone sm:text-4xl">{title}</h1>
        {subtitle && <p className="mt-1.5 text-sm text-muted-foreground">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function EmptyState({ icon, title, hint, action }: { icon: ReactNode; title: string; hint?: string; action?: ReactNode }) {
  return (
    <div className="panel grid place-items-center gap-3 px-6 py-14 text-center">
      <span className="grid size-14 place-items-center rounded-2xl border border-border bg-muted/40 text-amber">{icon}</span>
      <div>
        <div className="font-display text-xl text-bone">{title}</div>
        {hint && <p className="mx-auto mt-1 max-w-sm text-sm text-muted-foreground">{hint}</p>}
      </div>
      {action}
    </div>
  );
}

export function Field({ label, hint, children, className }: { label: string; hint?: string; children: ReactNode; className?: string }) {
  return (
    <label className={cn('block', className)}>
      <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-muted-foreground">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-muted-foreground/80">{hint}</span>}
    </label>
  );
}

export function ConfirmDialog({ open, onOpenChange, title, description, confirmLabel = 'Confirmar', destructive, onConfirm }: {
  open: boolean; onOpenChange: (v: boolean) => void; title: string; description: string;
  confirmLabel?: string; destructive?: boolean; onConfirm: () => void;
}) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent size="sm">
        <AlertDialogHeader>
          <AlertDialogTitle className="font-display text-2xl">{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancelar</AlertDialogCancel>
          <AlertDialogAction variant={destructive ? 'destructive' : 'default'} onClick={onConfirm}>{confirmLabel}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function Spinner({ className }: { className?: string }) {
  return <span className={cn('inline-block size-4 animate-spin rounded-full border-2 border-current border-t-transparent', className)} />;
}

export { Button };