import { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, Search, Pencil, Trash2, Phone, Mail, X, Users, UserCheck, UserX, Link2 } from 'lucide-react';
import { useClub } from '@/store';
import { requestBackend } from '@/api';
import { MEMBER_ROLES, type AppUser, type Member } from '@/types';
import { ConfirmDialog, EmptyState, PageHeader, Pill, UserAvatar, photoSrc } from '@/components/common';
import { MemberDialog } from '@/components/MemberDialog';
import { MemberInviteDialog } from '@/components/MemberInviteDialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cn } from '@/lib/utils';

const ROLE_HUE: Record<string, string> = {
  'DIRETORIA/PRESIDENTE': 'var(--blood)', 'DIRETOR/VICE-PRESIDENTE': 'var(--amber)', 'CONSELHO/SECRETARIO': 'var(--steel)',
  'DIRETORIA/FINANCEIRO': 'var(--acid)', 'DIRETORIA/DISCIPLINA': 'var(--rust)', 'CONSELHO/MANUTENÇÃO': 'var(--magenta)',
  'CONSELHO/ESTOQUE': 'var(--violet)', 'FULL PATCH/MENSALIDADE': 'var(--teal)', 'FULL PATCH': 'var(--tan)',
  'HALF PATCH': 'var(--steel)', 'PROSPECT': 'var(--violet)',
};

const ACCESS_META: Record<string, { label: string; hue: string }> = {
  none: { label: 'Sem acesso', hue: 'var(--tan)' },
  pendente: { label: 'Convite pendente', hue: 'var(--amber)' },
  ativo: { label: 'Acesso ativo', hue: 'var(--acid)' },
  bloqueado: { label: 'Bloqueado', hue: 'var(--blood)' },
};

export function Members() {
  const { members, deleteMember, bulkDeleteMembers, bulkActiveMembers, canEdit } = useClub();
  const [query, setQuery] = useState('');
  const [role, setRole] = useState('Todos');
  const [activeFilter, setActiveFilter] = useState<'todos' | 'ativos' | 'inativos'>('todos');
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [dialog, setDialog] = useState<{ open: boolean; editing?: Member | null }>({ open: false });
  const [confirm, setConfirm] = useState<{ ids: string[] } | null>(null);
  const [invite, setInvite] = useState<{ open: boolean; member: Member | null }>({ open: false, member: null });
  const [users, setUsers] = useState<AppUser[]>([]);
  const [usersReady, setUsersReady] = useState(false);

  const reloadUsers = useCallback(async () => {
    if (!canEdit) return;
    try { setUsers(await requestBackend('/api/users')); } catch { /* status de acesso é secundário */ }
    finally { setUsersReady(true); }
  }, [canEdit]);
  useEffect(() => { void reloadUsers(); }, [reloadUsers]);

  const userByMember = useMemo(() => {
    const map = new Map<string, AppUser>();
    for (const u of users) if (u.member_id) map.set(u.member_id, u);
    return map;
  }, [users]);

  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    return members.filter(m =>
      (role === 'Todos' || m.role === role) &&
      (activeFilter === 'todos' || (activeFilter === 'ativos' ? m.active : !m.active)) &&
      (!q || `${m.name} ${m.nickname ?? ''} ${m.role} ${m.phone ?? ''} ${m.email ?? ''}`.toLowerCase().includes(q)));
  }, [members, query, role, activeFilter]);

  const toggle = (id: string) => setChecked(prev => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const activeCount = members.filter(m => m.active).length;

  return (
    <div className="animate-fade-up">
      <PageHeader title="Membros" subtitle={`${activeCount} ativos de ${members.length} integrantes do clube.`}
        actions={canEdit ? <Button onClick={() => setDialog({ open: true, editing: null })}><Plus className="size-4" /> Novo membro</Button> : undefined} />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="relative min-w-[180px] flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={query} onChange={e => setQuery(e.target.value)} placeholder="Buscar por nome, alcunha, cargo…" className="pl-9" />
        </div>
        <Select value={role} onValueChange={setRole}>
          <SelectTrigger className="w-[160px]"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="Todos">Todos os cargos</SelectItem>{MEMBER_ROLES.map(r => <SelectItem key={r} value={r}>{r}</SelectItem>)}</SelectContent>
        </Select>
        <div className="flex gap-1.5">
          {(['todos', 'ativos', 'inativos'] as const).map(f => (
            <button key={f} onClick={() => setActiveFilter(f)}
              className={cn('rounded-full border px-3 py-1 text-xs font-semibold capitalize transition-colors', activeFilter === f ? 'border-amber bg-amber/15 text-amber' : 'border-border text-muted-foreground hover:text-bone')}>{f}</button>
          ))}
        </div>
      </div>

      {canEdit && checked.size > 0 && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber/40 bg-amber/10 px-3 py-2 text-sm">
          <span className="text-bone">{checked.size} selecionado(s)</span>
          <div className="flex flex-wrap gap-2">
            <Button variant="ghost" size="sm" onClick={() => { void bulkActiveMembers([...checked], true); setChecked(new Set()); }}><UserCheck className="size-4 text-acid" /> Ativar</Button>
            <Button variant="ghost" size="sm" onClick={() => { void bulkActiveMembers([...checked], false); setChecked(new Set()); }}><UserX className="size-4 text-amber" /> Desativar</Button>
            <Button variant="ghost" size="sm" onClick={() => setChecked(new Set())}><X className="size-4" /> Limpar</Button>
            <Button variant="destructive" size="sm" onClick={() => setConfirm({ ids: [...checked] })}><Trash2 className="size-4" /> Excluir</Button>
          </div>
        </div>
      )}

      {list.length === 0
        ? <EmptyState icon={<Users className="size-6" />} title="Nenhum membro encontrado" hint={canEdit ? 'Cadastre os integrantes para usar a chamada de presença nas reuniões.' : 'O administrador ainda não cadastrou integrantes.'}
            action={canEdit ? <Button onClick={() => setDialog({ open: true, editing: null })}><Plus className="size-4" /> Novo membro</Button> : undefined} />
        : <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
            {list.map(m => {
              const access = ACCESS_META[userByMember.get(m.id)?.status ?? 'none'];
              return (
              <div key={m.id} className={cn('panel group flex items-start gap-3 p-3.5 transition-colors hover:border-amber/40', checked.has(m.id) && 'border-amber/60 bg-amber/5', !m.active && 'opacity-60')}>
                {canEdit && <Checkbox checked={checked.has(m.id)} onCheckedChange={() => toggle(m.id)} className="mt-1" aria-label={`Selecionar ${m.name}`} />}
                <UserAvatar name={m.nickname || m.name} size={42} hue={ROLE_HUE[m.role] || 'var(--tan)'} photo={photoSrc(`/api/members/${m.id}/photo`, m.photo_version)} />
                <div className="min-w-0 flex-1">
                  <div className="truncate font-semibold text-bone">{m.name}</div>
                  {m.nickname && <div className="truncate text-xs text-amber">“{m.nickname}”</div>}
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                    <span className="rounded-md px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide" style={{ background: `color-mix(in srgb, ${ROLE_HUE[m.role] || 'var(--tan)'} 16%, transparent)`, color: ROLE_HUE[m.role] || 'var(--tan)' }}>{m.role}</span>
                    {!m.active && <Pill hue="var(--tan)">Inativo</Pill>}
                    {canEdit && <Pill hue={access.hue}>{access.label}</Pill>}
                  </div>
                  {m.phone && <div className="mt-1.5 inline-flex items-center gap-1 text-xs text-muted-foreground"><Phone className="size-3" />{m.phone}</div>}
                  {m.email && <div className="mt-1 flex items-center gap-1 text-xs text-muted-foreground"><Mail className="size-3 shrink-0" /><span className="truncate">{m.email}</span></div>}
                </div>
                {canEdit && (
                  <div className="flex shrink-0 flex-col gap-1 opacity-70 transition-opacity group-hover:opacity-100">
                    <Button variant="ghost" size="icon-xs" aria-label={`Link de cadastro de ${m.name}`} title="Link de cadastro" disabled={!usersReady} onClick={() => setInvite({ open: true, member: m })}><Link2 /></Button>
                    <Button variant="ghost" size="icon-xs" aria-label="Editar" onClick={() => setDialog({ open: true, editing: m })}><Pencil /></Button>
                    <Button variant="ghost" size="icon-xs" aria-label="Excluir" className="text-danger hover:text-danger" onClick={() => setConfirm({ ids: [m.id] })}><Trash2 /></Button>
                  </div>
                )}
              </div>
              );
            })}
          </div>}

      <MemberDialog open={dialog.open} onOpenChange={v => setDialog(d => ({ ...d, open: v }))} editing={dialog.editing} />
      <MemberInviteDialog open={invite.open} member={invite.member} user={invite.member ? userByMember.get(invite.member.id) ?? null : null}
        onOpenChange={v => setInvite(s => ({ ...s, open: v }))} onChanged={() => void reloadUsers()} />
      <ConfirmDialog open={!!confirm} onOpenChange={v => !v && setConfirm(null)} destructive
        title={confirm && confirm.ids.length > 1 ? `Excluir ${confirm.ids.length} membros?` : 'Excluir membro?'}
        description="O membro sai do clube e da chamada. Você pode desfazer logo após a exclusão."
        confirmLabel="Excluir"
        onConfirm={() => { if (!confirm) return; const ids = confirm.ids; setConfirm(null); setChecked(new Set()); if (ids.length === 1) void deleteMember(ids[0]); else void bulkDeleteMembers(ids); }} />
    </div>
  );
}