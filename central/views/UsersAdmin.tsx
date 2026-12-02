import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { UserCog, UserPlus, Link2, KeyRound, Ban, Trash2, ShieldCheck, Copy } from 'lucide-react';
import { useClub } from '@/store';
import type { AppUser } from '@/types';
import { jsonInit, message, requestBackend } from '@/api';
import { ConfirmDialog, EmptyState, Field, PageHeader, Pill, Spinner, UserAvatar, photoSrc } from '@/components/common';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

const STATUS_META: Record<AppUser['status'], { label: string; hue: string }> = {
  pendente: { label: 'Pendente', hue: 'var(--amber)' },
  ativo: { label: 'Ativo', hue: 'var(--acid)' },
  bloqueado: { label: 'Bloqueado', hue: 'var(--blood)' },
};

export function UsersAdmin() {
  const { me, members } = useClub();
  const [users, setUsers] = useState<AppUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState('');
  const [memberId, setMemberId] = useState('none');
  const [busy, setBusy] = useState(false);
  const [inviteLink, setInviteLink] = useState<{ name: string; url: string } | null>(null);
  const [confirm, setConfirm] = useState<{ kind: 'reset' | 'block' | 'delete'; user: AppUser } | null>(null);

  const refresh = useCallback(async () => {
    try { setUsers(await requestBackend('/api/users')); }
    catch (e) { toast.error(message(e)); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  const linkOf = (token: string) => `${window.location.origin}/?convite=${token}`;

  const create = async () => {
    if (!name.trim()) { toast.error('Informe o nome do usuário.'); return; }
    setBusy(true);
    try {
      const res = await requestBackend('/api/users', jsonInit('POST', { id: crypto.randomUUID(), name: name.trim(), member_id: memberId === 'none' ? null : memberId }));
      setUsers(prev => [...prev, res.user]);
      setInviteLink({ name: res.user.name, url: linkOf(res.invite_token) });
      setCreateOpen(false); setName(''); setMemberId('none');
      toast.success('Usuário criado. Envie o link de convite para a pessoa.');
    } catch (e) { toast.error(message(e)); }
    finally { setBusy(false); }
  };

  const regenerate = async (u: AppUser) => {
    try {
      const res = await requestBackend(`/api/users/${u.id}/invite`, { method: 'POST' });
      setInviteLink({ name: u.name, url: linkOf(res.invite_token) });
      await refresh();
    } catch (e) { toast.error(message(e)); }
  };

  const setStatus = async (u: AppUser, status: 'ativo' | 'bloqueado') => {
    try {
      await requestBackend(`/api/users/${u.id}`, jsonInit('PATCH', { status }));
      toast.success(status === 'bloqueado' ? `${u.name} foi bloqueado.` : `${u.name} foi desbloqueado.`);
      await refresh();
    } catch (e) { toast.error(message(e)); }
  };

  const remove = async (u: AppUser) => {
    try {
      await requestBackend(`/api/users/${u.id}`, { method: 'DELETE' });
      toast.success(`${u.name} foi removido.`);
      await refresh();
    } catch (e) { toast.error(message(e)); }
  };

  const copyLink = async () => {
    if (!inviteLink) return;
    try { await navigator.clipboard.writeText(inviteLink.url); toast.success('Link copiado.'); }
    catch { toast.error('Não foi possível copiar. Selecione o link e copie manualmente.'); }
  };

  const confirmMeta = confirm ? {
    reset: { title: `Redefinir senha de ${confirm.user.name}?`, description: 'A pessoa volta para o primeiro acesso com um novo link de convite e as sessões atuais são encerradas.', label: 'Gerar novo convite', destructive: false },
    block: { title: `Bloquear ${confirm.user.name}?`, description: 'O acesso é encerrado imediatamente. Você pode desbloquear depois.', label: 'Bloquear', destructive: true },
    delete: { title: `Excluir ${confirm.user.name}?`, description: 'A conta de acesso é removida permanentemente. O membro do clube, se vinculado, não é afetado.', label: 'Excluir', destructive: true },
  }[confirm.kind] : null;

  return (
    <div className="animate-fade-up">
      <PageHeader title="Usuários" subtitle="Contas de acesso à central. Integrantes entram em modo somente leitura."
        actions={<Button onClick={() => setCreateOpen(true)}><UserPlus className="size-4" /> Novo usuário</Button>} />

      <div className="mb-4 rounded-xl border border-border bg-muted/20 px-4 py-3 text-sm text-muted-foreground">
        <strong className="text-bone">Como funciona:</strong> crie o usuário (opcionalmente vinculado a um membro do clube), copie o link de convite e envie para a pessoa. No primeiro acesso ela cadastra e-mail e senha. Apenas você, administrador, edita reuniões, agenda e membros.
      </div>

      {loading
        ? <div className="grid place-items-center py-16"><Spinner className="text-amber" /></div>
        : users.length === 0
          ? <EmptyState icon={<UserCog className="size-6" />} title="Nenhum usuário ainda" hint="Crie contas para que os integrantes acessem a central em modo somente leitura."
              action={<Button onClick={() => setCreateOpen(true)}><UserPlus className="size-4" /> Novo usuário</Button>} />
          : <div className="grid gap-2.5">
              {users.map(u => {
                const self = u.id === me?.id;
                const meta = STATUS_META[u.status];
                const linked = u.member_id ? members.find(m => m.id === u.member_id) : null;
                return (
                  <div key={u.id} className="panel flex flex-wrap items-center gap-3 p-3.5">
                    <UserAvatar name={u.name} size={40} hue={u.level === 'admin' ? 'var(--blood)' : 'var(--tan)'} photo={photoSrc(`/api/users/${u.id}/photo`, u.photo_version)} />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate font-semibold text-bone">{u.name}</span>
                        {self && <Pill hue="var(--steel)">você</Pill>}
                        <Pill hue={u.level === 'admin' ? 'var(--blood)' : 'var(--tan)'}>{u.level === 'admin' ? 'Admin' : 'Somente leitura'}</Pill>
                        <Pill hue={meta.hue}>{meta.label}</Pill>
                      </div>
                      <div className="mt-1 truncate text-xs text-muted-foreground">
                        {u.email ?? 'Sem e-mail ainda'}{linked ? ` · vinculado a ${linked.name}` : ''}
                      </div>
                    </div>
                    {!self && (
                      <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                        {u.status === 'pendente' && <Button variant="ghost" size="sm" onClick={() => void regenerate(u)}><Link2 className="size-4 text-amber" /> Novo convite</Button>}
                        {u.status === 'ativo' && <Button variant="ghost" size="sm" onClick={() => setConfirm({ kind: 'reset', user: u })}><KeyRound className="size-4" /> Redefinir senha</Button>}
                        {u.status === 'ativo' && <Button variant="ghost" size="sm" onClick={() => setConfirm({ kind: 'block', user: u })}><Ban className="size-4 text-amber" /> Bloquear</Button>}
                        {u.status === 'bloqueado' && <Button variant="ghost" size="sm" onClick={() => void setStatus(u, 'ativo')}><ShieldCheck className="size-4 text-acid" /> Desbloquear</Button>}
                        <Button variant="ghost" size="icon-xs" aria-label={`Excluir ${u.name}`} className="text-danger hover:text-danger" onClick={() => setConfirm({ kind: 'delete', user: u })}><Trash2 /></Button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>}

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="font-display text-2xl">Novo usuário</DialogTitle>
            <DialogDescription>A pessoa recebe um link de convite para cadastrar e-mail e senha no primeiro acesso. O acesso é somente leitura.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4">
            <Field label="Nome">
              <Input value={name} onChange={e => setName(e.target.value)} placeholder="Ex.: João Souza" autoFocus />
            </Field>
            <Field label="Vincular a um membro do clube (opcional)">
              <Select value={memberId} onValueChange={setMemberId}>
                <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Sem vínculo</SelectItem>
                  {members.map(m => <SelectItem key={m.id} value={m.id}>{m.name}{m.nickname ? ` (“${m.nickname}”)` : ''}</SelectItem>)}
                </SelectContent>
              </Select>
            </Field>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)} disabled={busy}>Cancelar</Button>
            <Button onClick={() => void create()} disabled={busy}>{busy && <Spinner />} Criar e gerar convite</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!inviteLink} onOpenChange={v => !v && setInviteLink(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="font-display text-2xl">Link de convite</DialogTitle>
            <DialogDescription>Envie este link para {inviteLink?.name}. Ele vale por 7 dias e só pode ser usado uma vez.</DialogDescription>
          </DialogHeader>
          <div className="flex gap-2">
            <Input readOnly value={inviteLink?.url ?? ''} onFocus={e => e.target.select()} className="font-mono text-xs" />
            <Button variant="outline" onClick={() => void copyLink()}><Copy className="size-4" /> Copiar</Button>
          </div>
          <DialogFooter>
            <Button onClick={() => setInviteLink(null)}>Fechar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog open={!!confirm} onOpenChange={v => !v && setConfirm(null)} destructive={confirmMeta?.destructive}
        title={confirmMeta?.title ?? ''} description={confirmMeta?.description ?? ''} confirmLabel={confirmMeta?.label ?? 'Confirmar'}
        onConfirm={() => {
          if (!confirm) return;
          const { kind, user } = confirm; setConfirm(null);
          if (kind === 'reset') void regenerate(user);
          else if (kind === 'block') void setStatus(user, 'bloqueado');
          else void remove(user);
        }} />
    </div>
  );
}