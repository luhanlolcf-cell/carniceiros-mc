import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Copy, Link2, Send } from 'lucide-react';
import { useClub } from '@/store';
import type { AppUser, Member } from '@/types';
import { jsonInit, message, requestBackend } from '@/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Field, Pill, Spinner } from '@/components/common';

const linkOf = (token: string) => `${window.location.origin}/?convite=${token}`;

const STATUS_META: Record<AppUser['status'], { label: string; hue: string }> = {
  pendente: { label: 'Convite pendente', hue: 'var(--amber)' },
  ativo: { label: 'Acesso ativo', hue: 'var(--acid)' },
  bloqueado: { label: 'Bloqueado', hue: 'var(--blood)' },
};

export function MemberInviteDialog({ open, onOpenChange, member, user, onChanged }: {
  open: boolean; onOpenChange: (v: boolean) => void; member: Member | null; user: AppUser | null; onChanged: () => void;
}) {
  const { me, updateMember } = useClub();
  const [busy, setBusy] = useState(false);
  const [sending, setSending] = useState(false);
  const [url, setUrl] = useState<string | null>(null);
  const [phone, setPhone] = useState('');

  useEffect(() => { if (open) { setUrl(null); setBusy(false); setSending(false); setPhone(member?.phone ?? ''); } }, [open, member?.id]);

  const self = !!user && user.id === me?.id;
  const meta = user ? STATUS_META[user.status] : { label: 'Sem acesso', hue: 'var(--tan)' };
  const action = self ? null
    : !user ? { label: 'Gerar link de cadastro', hint: 'Cria uma conta somente leitura vinculada a este membro e gera o link de primeiro acesso.', warn: false }
    : user.status === 'pendente' ? { label: 'Gerar novo link', hint: 'Gera um novo link de primeiro acesso; o link anterior deixa de valer.', warn: false }
    : user.status === 'bloqueado' ? { label: 'Reenviar link de cadastro', hint: 'Reativa o primeiro acesso com um novo link.', warn: false }
    : { label: 'Redefinir senha e gerar link', hint: 'A pessoa volta ao primeiro acesso: as sessões atuais são encerradas e ela cadastra uma nova senha.', warn: true };

  const generate = async () => {
    if (!member) return;
    setBusy(true);
    try {
      const res = user
        ? await requestBackend(`/api/users/${user.id}/invite`, { method: 'POST' })
        : await requestBackend('/api/users', jsonInit('POST', { id: crypto.randomUUID(), name: member.name, member_id: member.id }));
      setUrl(linkOf(res.invite_token));
      onChanged();
      toast.success('Link de cadastro gerado.');
    } catch (e) { toast.error(message(e)); }
    finally { setBusy(false); }
  };

  const copy = async () => {
    if (!url) return;
    try { await navigator.clipboard.writeText(url); toast.success('Link copiado.'); }
    catch { toast.error('Não foi possível copiar. Selecione o link e copie manualmente.'); }
  };

  const sendWhats = async () => {
    if (!url || !member) return;
    const value = phone.trim();
    if (!value) { toast.error('Cadastre o telefone do membro com DDD.'); return; }
    setSending(true);
    try {
      if (value !== (member.phone ?? '')) await updateMember(member.id, { phone: value });
      await requestBackend('/api/whatsapp/invite', jsonInit('POST', { member_id: member.id, url }));
      toast.success(`Link enviado para ${value}.`);
    } catch (e) { toast.error(message(e)); }
    finally { setSending(false); }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="font-display text-2xl">{url ? `Link de ${member?.name ?? 'membro'}` : 'Link de cadastro'}</DialogTitle>
          <DialogDescription>
            {url
              ? 'Válido por 7 dias e só pode ser usado uma vez. Copie ou envie direto ao WhatsApp do membro.'
              : <>Gere o link de primeiro acesso de <strong className="text-bone">{member?.name}</strong>. O acesso é somente leitura.</>}
          </DialogDescription>
        </DialogHeader>

        {url ? (
          <div className="grid gap-4">
            <div className="flex gap-2">
              <Input readOnly value={url} onFocus={e => e.target.select()} className="font-mono text-xs" />
              <Button variant="outline" onClick={() => void copy()}><Copy className="size-4" /> Copiar</Button>
            </div>
            <div className="grid gap-2 rounded-lg border border-border bg-muted/20 p-3">
              <Field label="Telefone do membro (com DDD)">
                <Input value={phone} onChange={e => setPhone(e.target.value)} placeholder="(11) 99999-0000" />
              </Field>
              <Button variant="outline" onClick={() => void sendWhats()} disabled={sending} className="w-full">
                {sending ? <Spinner /> : <Send className="size-4 text-acid" />} Enviar no WhatsApp
              </Button>
              <p className="text-xs text-muted-foreground">O link vai direto para o número cadastrado. Apenas o administrador cadastra o telefone e envia.</p>
            </div>
          </div>
        ) : (
          <div className="grid gap-4">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Situação:</span>
              <Pill hue={meta.hue}>{self ? 'Você (admin)' : meta.label}</Pill>
            </div>
            {self
              ? <p className="text-sm text-muted-foreground">Este membro está vinculado à sua conta de administrador. Use a tela Usuários para gerenciar o seu próprio acesso.</p>
              : action && <p className={action.warn ? 'text-sm text-amber' : 'text-sm text-muted-foreground'}>{action.hint}</p>}
          </div>
        )}

        <DialogFooter>
          {url
            ? <Button onClick={() => onOpenChange(false)}>Fechar</Button>
            : <>
                <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>Cancelar</Button>
                {action && <Button onClick={() => void generate()} disabled={busy}>{busy ? <Spinner /> : <Link2 className="size-4" />} {action.label}</Button>}
              </>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}