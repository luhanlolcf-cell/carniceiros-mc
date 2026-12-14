import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Bell, BellRing, Plus, Trash2, Clock, CheckCheck, XCircle } from 'lucide-react';
import { useClub } from '@/store';
import type { Reminder } from '@/types';
import { jsonInit, message, requestBackend } from '@/api';
import { ConfirmDialog, EmptyState, Field, PageHeader, Pill, Spinner } from '@/components/common';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

const STATUS_META: Record<Reminder['status'], { label: string; hue: string; icon: typeof Bell }> = {
  pending: { label: 'Agendado', hue: 'var(--amber)', icon: Clock },
  sent: { label: 'Enviado', hue: 'var(--acid)', icon: CheckCheck },
  failed: { label: 'Falhou', hue: 'var(--blood)', icon: XCircle },
};

const fmt = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

export function RemindersAdmin() {
  const { members } = useClub();
  const [items, setItems] = useState<Reminder[]>([]);
  const [loading, setLoading] = useState(true);
  const [createOpen, setCreateOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<Reminder | null>(null);

  const [memberId, setMemberId] = useState('');
  const [subject, setSubject] = useState('');
  const [msgBody, setMsgBody] = useState('');
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');

  const refresh = useCallback(async () => {
    try { setItems(await requestBackend('/api/admin/reminders')); }
    catch (e) { toast.error(message(e)); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  const create = async () => {
    if (!memberId) { toast.error('Selecione o integrante.'); return; }
    if (!subject.trim()) { toast.error('Informe o assunto.'); return; }
    if (!msgBody.trim()) { toast.error('Escreva a mensagem.'); return; }
    if (!date || !time) { toast.error('Defina data e hora do envio.'); return; }
    setBusy(true);
    try {
      const scheduled_at = new Date(`${date}T${time}:00`).toISOString();
      const member = members.find(m => m.id === memberId);
      await requestBackend('/api/admin/reminders', jsonInit('POST', {
        member_id: memberId,
        member_name: member?.name ?? '',
        phone: member?.phone ?? '',
        subject: subject.trim(),
        message: msgBody.trim(),
        scheduled_at,
      }));
      toast.success('Lembrete agendado.');
      setCreateOpen(false); setMemberId(''); setSubject(''); setMsgBody(''); setDate(''); setTime('');
      await refresh();
    } catch (e) { toast.error(message(e)); }
    finally { setBusy(false); }
  };

  const remove = async (r: Reminder) => {
    try {
      await requestBackend(`/api/admin/reminders/${r.id}`, jsonInit('DELETE', {}));
      setItems(prev => prev.filter(x => x.id !== r.id));
      toast.success('Lembrete removido.');
    } catch (e) { toast.error(message(e)); }
    finally { setConfirm(null); }
  };

  if (loading) return <div className="grid place-items-center py-20"><Spinner className="text-amber" /></div>;

  const active = items.filter(r => r.status === 'pending');
  const past = items.filter(r => r.status !== 'pending');

  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-6">
      <PageHeader title="Lembretes por WhatsApp" subtitle="Agende uma mensagem individual de WhatsApp para um integrante. O envio acontece no horário marcado, quando a central está aberta."
        actions={<Button size="sm" onClick={() => setCreateOpen(true)}><Plus className="size-4" /> Novo lembrete</Button>} />

      {active.length === 0 && past.length === 0 && <EmptyState icon={<BellRing className="size-6" />} title="Nenhum lembrete agendado" hint="Crie um lembrete para que a central avise um integrante no dia e hora combinados." />}

      {active.length > 0 && (
        <section className="mt-4">
          <h2 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Agendados ({active.length})</h2>
          <div className="mt-2 grid gap-3">
            {active.map(r => <ReminderCard key={r.id} r={r} onDelete={() => setConfirm(r)} />)}
          </div>
        </section>
      )}

      {past.length > 0 && (
        <section className="mt-6">
          <h2 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Histórico ({past.length})</h2>
          <div className="mt-2 grid gap-3">
            {past.map(r => <ReminderCard key={r.id} r={r} onDelete={() => setConfirm(r)} />)}
          </div>
        </section>
      )}

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Novo lembrete</DialogTitle>
            <DialogDescription>Agende uma mensagem de WhatsApp individual para um integrante.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-2">
            <Field label="Integrante">
              <Select value={memberId} onValueChange={setMemberId}>
                <SelectTrigger><SelectValue placeholder="Selecionar…" /></SelectTrigger>
                <SelectContent>
                  {members.filter(m => m.phone).map(m => (
                    <SelectItem key={m.id} value={m.id}>{m.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Assunto">
              <Input value={subject} onChange={e => setSubject(e.target.value)} placeholder="Ex.: Pagar mensalidade" />
            </Field>
            <Field label="Mensagem">
              <textarea
                value={msgBody}
                onChange={e => setMsgBody(e.target.value)}
                placeholder="Corpo da mensagem que o integrante vai receber…"
                className="min-h-[80px] w-full rounded-md border bg-transparent px-3 py-2 text-sm text-bone outline-none placeholder:text-muted-foreground focus:border-amber"
              />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Data">
                <Input type="date" value={date} onChange={e => setDate(e.target.value)} />
              </Field>
              <Field label="Hora">
                <Input type="time" value={time} onChange={e => setTime(e.target.value)} />
              </Field>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)}>Cancelar</Button>
            <Button disabled={busy} onClick={() => void create()}>
              {busy ? <Spinner className="size-4" /> : <Bell className="size-4" />} Agendar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={!!confirm}
        onOpenChange={() => setConfirm(null)}
        title="Remover lembrete?"
        description={confirm ? `"${confirm.subject}" para ${confirm.member_name}` : ''}
        onConfirm={() => confirm && void remove(confirm)}
      />
    </div>
  );
}

function ReminderCard({ r, onDelete }: { r: Reminder; onDelete: () => void }) {
  const meta = STATUS_META[r.status];
  const Icon = meta.icon;
  return (
    <div className="panel flex items-start gap-3 p-4">
      <Icon className="mt-0.5 size-5 shrink-0" style={{ color: meta.hue }} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-semibold text-bone">{r.subject}</span>
          <Pill hue={meta.hue}>{meta.label}</Pill>
        </div>
        <div className="mt-1 text-xs text-muted-foreground">
          {r.member_name} · {fmt.format(new Date(r.scheduled_at))}
          {r.sent_at && <span> · enviado {fmt.format(new Date(r.sent_at))}</span>}
        </div>
        {r.message && <div className="mt-2 text-xs text-bone/80 line-clamp-2">{r.message}</div>}
        {r.error && <div className="mt-1 text-xs text-blood">{r.error}</div>}
      </div>
      <Button variant="ghost" size="icon" className="shrink-0 text-muted-foreground hover:text-blood" onClick={onDelete}>
        <Trash2 className="size-4" />
      </Button>
    </div>
  );
}
