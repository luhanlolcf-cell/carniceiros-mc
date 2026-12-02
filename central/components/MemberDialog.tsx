import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { useClub } from '@/store';
import { MEMBER_ROLES, type Member } from '@/types';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Field, Spinner } from '@/components/common';

export function MemberDialog({ open, onOpenChange, editing }: { open: boolean; onOpenChange: (v: boolean) => void; editing?: Member | null }) {
  const { createMember, updateMember } = useClub();
  const [name, setName] = useState('');
  const [nickname, setNickname] = useState('');
  const [role, setRole] = useState<string>('FULL PATCH');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [active, setActive] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      setName(editing?.name ?? ''); setNickname(editing?.nickname ?? '');
      setRole(editing?.role ?? 'FULL PATCH'); setPhone(editing?.phone ?? ''); setEmail(editing?.email ?? ''); setActive(editing?.active ?? true);
    }
  }, [open, editing]);

  const submit = async () => {
    if (!name.trim()) { toast.error('Informe o nome do membro.'); return; }
    setBusy(true);
    try {
      const data = { name: name.trim(), nickname: nickname.trim() || null, role, phone: phone.trim() || null, email: email.trim() || null, active };
      if (editing) await updateMember(editing.id, data);
      else await createMember(data);
      onOpenChange(false);
    } catch { /* toast já exibido pelo store */ }
    finally { setBusy(false); }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="font-display text-2xl">{editing ? 'Editar membro' : 'Novo membro'}</DialogTitle>
          <DialogDescription>{editing ? 'Atualize os dados do integrante.' : 'Cadastre um integrante do Carniceiros MC.'}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          <Field label="Nome completo">
            <Input value={name} onChange={e => setName(e.target.value)} placeholder="Ex.: Marco Silva" autoFocus />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Alcunha / colete">
              <Input value={nickname} onChange={e => setNickname(e.target.value)} placeholder="Carniceiro" />
            </Field>
            <Field label="Telefone">
              <Input value={phone} onChange={e => setPhone(e.target.value)} placeholder="(11) 99999-0000" />
            </Field>
          </div>
          <Field label="Cargo / função">
            <Select value={role} onValueChange={setRole}>
              <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>{MEMBER_ROLES.map(r => <SelectItem key={r} value={r}>{r}</SelectItem>)}</SelectContent>
            </Select>
          </Field>
          <Field label="E-mail" hint="Recebe a agenda por e-mail quando um novo evento é adicionado.">
            <Input type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="membro@email.com" />
          </Field>
          <div className="flex items-center justify-between rounded-lg border border-border bg-muted/30 px-3 py-2.5">
            <div>
              <div className="text-sm font-medium text-bone">Membro ativo</div>
              <div className="text-xs text-muted-foreground">Inativos não entram na chamada por padrão.</div>
            </div>
            <Switch checked={active} onCheckedChange={setActive} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>Cancelar</Button>
          <Button onClick={submit} disabled={busy}>{busy && <Spinner />}{editing ? 'Salvar' : 'Adicionar'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}