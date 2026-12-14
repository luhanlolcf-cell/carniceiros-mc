import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { useClub } from '@/store';
import { MEMBER_CARGOS, MEMBER_FUNCOES, MEMBER_PATCHES, type Member, type MemberCargo, type MemberFuncao, type MemberPatch } from '@/types';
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
  // "none" é o sentinela do Select (Radix não aceita valor vazio); vira null ao salvar.
  const [cargo, setCargo] = useState<MemberCargo>('GERAL');
  const [funcao, setFuncao] = useState<MemberFuncao | 'none'>('none');
  const [patch, setPatch] = useState<MemberPatch | 'none'>('none');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [active, setActive] = useState(true);
  const [podeFiado, setPodeFiado] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      setName(editing?.name ?? ''); setNickname(editing?.nickname ?? '');
      setCargo(editing?.cargo ?? 'GERAL'); setFuncao(editing?.funcao ?? 'none'); setPatch(editing?.patch ?? 'none');
      setPhone(editing?.phone ?? ''); setEmail(editing?.email ?? ''); setActive(editing?.active ?? true);
      setPodeFiado(editing?.pode_fiado === true);
    }
  }, [open, editing]);

  const submit = async () => {
    if (!name.trim()) { toast.error('Informe o nome do membro.'); return; }
    setBusy(true);
    try {
      const data = {
        name: name.trim(), nickname: nickname.trim() || null,
        cargo, funcao: funcao === 'none' ? null : funcao, patch: patch === 'none' ? null : patch,
        phone: phone.trim() || null, email: email.trim() || null, active, pode_fiado: podeFiado,
      };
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
          <Field label="Cargo" hint="DIRETORIA e CONSELHO editam a agenda e o estoque; GERAL apenas consulta.">
            <Select value={cargo} onValueChange={v => setCargo(v as MemberCargo)}>
              <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>{MEMBER_CARGOS.map(c => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
            </Select>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Função" hint="MENSALIDADE libera o lançamento de pagamentos.">
              <Select value={funcao} onValueChange={v => setFuncao(v as MemberFuncao | 'none')}>
                <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Sem função</SelectItem>
                  {MEMBER_FUNCOES.map(f => <SelectItem key={f} value={f}>{f}</SelectItem>)}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Situação do patch">
              <Select value={patch} onValueChange={v => setPatch(v as MemberPatch | 'none')}>
                <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Não informada</SelectItem>
                  {MEMBER_PATCHES.map(p => <SelectItem key={p} value={p}>{p}</SelectItem>)}
                </SelectContent>
              </Select>
            </Field>
          </div>
          <Field label="E-mail" hint="Recebe a agenda por e-mail quando a data é divulgada (festa ou evento fixado).">
            <Input type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="membro@email.com" />
          </Field>
          <div className="flex items-center justify-between rounded-lg border border-border bg-muted/30 px-3 py-2.5">
            <div>
              <div className="text-sm font-medium text-bone">Membro ativo</div>
              <div className="text-xs text-muted-foreground">Inativos não entram na chamada por padrão.</div>
            </div>
            <Switch checked={active} onCheckedChange={setActive} />
          </div>
          <div className="flex items-center justify-between rounded-lg border border-border bg-muted/30 px-3 py-2.5">
            <div>
              <div className="text-sm font-medium text-bone">Lança o fiado do bar</div>
              <div className="text-xs text-muted-foreground">Marca e acerta o caderno de todos os integrantes.</div>
            </div>
            <Switch checked={podeFiado} onCheckedChange={setPodeFiado} />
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