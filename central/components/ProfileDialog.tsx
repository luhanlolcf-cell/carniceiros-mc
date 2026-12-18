import { useEffect, useRef, useState } from 'react';
import { Camera, Pencil, Smartphone, Trash2, UserRound } from 'lucide-react';
import { compressImage, message, requestBackend, signedPath, uploadToSigned } from '@/api';
import { useClub } from '@/store';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Field, Spinner, UserAvatar, photoSrc } from '@/components/common';

const LEVEL_LABEL: Record<string, string> = { admin: 'Administrador', membro: 'Membro' };

export function ProfileDialog({ open, onOpenChange, onInstalar }: { open: boolean; onOpenChange: (v: boolean) => void; onInstalar?: () => void }) {
  const { me, updateMe, refreshMe, reloadMembers } = useClub();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [changingEmail, setChangingEmail] = useState(false);
  const [saving, setSaving] = useState(false);
  const [sending, setSending] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setName(me?.name ?? ''); setEmail(me?.email ?? ''); setChangingEmail(false); setError(null); setSending(false); setRemoving(false);
  }, [open, me?.name, me?.email]);

  const busy = sending || removing || saving;
  const emailDirty = changingEmail && !!email.trim() && email.trim().toLowerCase() !== (me?.email ?? '').toLowerCase();
  const dirty = name.trim() !== (me?.name ?? '') || emailDirty;

  const pick = async (file: File) => {
    if (!file.type.startsWith('image/')) { setError('Escolha um arquivo de imagem (JPG, PNG ou WebP).'); return; }
    setError(null); setSending(true);
    try {
      const blob = await compressImage(file, { maxDim: 256, maxBytes: 400_000 });
      const intent = await requestBackend('/api/me/photo', { method: 'POST' });
      await uploadToSigned(signedPath(intent), blob);
      await requestBackend('/api/me/photo/confirm', { method: 'POST' });
      await refreshMe();
      // Membros e Mensalidades usam a versão da foto vinda da lista de membros.
      void reloadMembers();
      setError(null);
    } catch (e) { setError(message(e)); }
    finally { setSending(false); }
  };

  const remove = async () => {
    setError(null); setRemoving(true);
    try { await requestBackend('/api/me/photo', { method: 'DELETE' }); await refreshMe(); void reloadMembers(); }
    catch (e) { setError(message(e)); }
    finally { setRemoving(false); }
  };

  const save = async () => {
    setError(null); setSaving(true);
    try { await updateMe(emailDirty ? { name: name.trim(), email: email.trim() } : { name: name.trim() }); onOpenChange(false); }
    catch (e) { setError(message(e)); }
    finally { setSaving(false); }
  };

  return (
    <Dialog open={open} onOpenChange={v => { if (!busy) onOpenChange(v); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 font-display text-2xl"><UserRound className="size-5 text-amber" /> Meu perfil</DialogTitle>
          <DialogDescription>Estes dados são só seus: cada pessoa edita o próprio nome, e-mail e foto de perfil.</DialogDescription>
        </DialogHeader>

        <input ref={inputRef} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only"
          onChange={e => { const f = e.target.files?.[0]; if (f) void pick(f); e.target.value = ''; }} />

        <div className="flex flex-col items-center gap-3">
          <button type="button" onClick={() => inputRef.current?.click()} disabled={busy}
            className="group relative rounded-full outline-none focus-visible:ring-2 focus-visible:ring-amber"
            title={me?.has_photo ? 'Trocar foto' : 'Escolher foto'}>
            <UserAvatar name={me?.name ?? '—'} size={92} photo={photoSrc('/api/me/photo', me?.photo_version)} />
            <span className="absolute -bottom-1 -right-1 grid size-8 place-items-center rounded-full border border-border bg-background text-amber transition-colors group-hover:bg-amber/15">
              {sending ? <Spinner className="size-4" /> : <Camera className="size-4" />}
            </span>
          </button>
          <div className="flex items-center gap-2">
            <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => inputRef.current?.click()}>
              <Camera className="size-4" /> {sending ? 'Enviando…' : me?.has_photo ? 'Trocar foto' : 'Escolher foto'}
            </Button>
            {me?.has_photo && (
              <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => void remove()}>
                {removing ? <Spinner className="size-4" /> : <Trash2 className="size-4" />} Remover
              </Button>
            )}
          </div>
          <span className="text-xs text-muted-foreground">JPG, PNG ou WebP · recortada em quadrado e otimizada automaticamente</span>
        </div>

        <form className="grid gap-4" onSubmit={e => { e.preventDefault(); void save(); }}>
          <Field label="Nome">
            <Input value={name} onChange={e => setName(e.target.value)} maxLength={120} autoComplete="off" placeholder="Como o clube te chama" />
          </Field>
          <Field label="E-mail" hint={changingEmail ? 'Trocar o e-mail também troca o seu login.' : 'Usado para o seu login e para os avisos da agenda.'}>
            {changingEmail ? (
              <Input type="email" value={email} onChange={e => setEmail(e.target.value)} autoComplete="off" placeholder="voce@exemplo.com" autoFocus />
            ) : (
              <div className="flex items-center gap-2">
                <Input readOnly tabIndex={-1} value={me?.email ?? 'sem e-mail'} className="flex-1" />
                <Button type="button" variant="outline" size="sm" disabled={busy}
                  onClick={() => { setChangingEmail(true); setEmail(''); }}>
                  <Pencil className="size-3.5" /> Alterar
                </Button>
              </div>
            )}
          </Field>
          <p className="text-xs text-muted-foreground">
            Nível de acesso: <span className="font-semibold text-bone">{LEVEL_LABEL[me?.level ?? 'membro'] ?? me?.level ?? '—'}</span>.
            {me?.level !== 'admin' && ' Para mudar permissões ou vincular a um membro, fale com o administrador.'}
          </p>
          {onInstalar && (
            <button type="button" onClick={onInstalar}
              className="flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm font-semibold text-muted-foreground transition-colors hover:border-amber/50 hover:text-amber">
              <Smartphone className="size-4" /> Instalar no celular
            </button>
          )}
          {error && <p className="rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-sm text-bone">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={busy} onClick={() => onOpenChange(false)}>Fechar</Button>
            <Button type="submit" disabled={!dirty || busy}>{saving ? <Spinner className="size-4" /> : null} Salvar</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
