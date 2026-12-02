import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { useClub } from '@/store';
import { MEETING_KINDS, type Meeting } from '@/types';
import { toDateStr } from '@/lib/format';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Field, Spinner } from '@/components/common';

function parts(iso?: string | null) {
  if (!iso) return { date: toDateStr(new Date()), time: '20:00' };
  const d = new Date(iso);
  return { date: toDateStr(d), time: `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` };
}

export function MeetingDialog({ open, onOpenChange, editing, onCreated }: { open: boolean; onOpenChange: (v: boolean) => void; editing?: Meeting | null; onCreated?: (m: Meeting) => void }) {
  const { createMeeting, updateMeeting } = useClub();
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState<string>('Ordinária');
  const [location, setLocation] = useState('');
  const [date, setDate] = useState(toDateStr(new Date()));
  const [time, setTime] = useState('20:00');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      setTitle(editing?.title ?? ''); setKind(editing?.kind ?? 'Ordinária'); setLocation(editing?.location ?? '');
      const p = parts(editing?.scheduled_at); setDate(p.date); setTime(p.time);
    }
  }, [open, editing]);

  const submit = async () => {
    if (!title.trim()) { toast.error('Dê um título à reunião.'); return; }
    if (!date || !time) { toast.error('Informe data e hora.'); return; }
    const scheduled_at = new Date(`${date}T${time}:00`).toISOString();
    setBusy(true);
    try {
      if (editing) {
        await updateMeeting(editing.id, { title: title.trim(), kind, location: location.trim() || null, scheduled_at }, editing.version);
      } else {
        const created = await createMeeting({ title: title.trim(), kind, location: location.trim() || null, scheduled_at });
        onCreated?.(created);
      }
      onOpenChange(false);
    } catch { /* toast no store */ }
    finally { setBusy(false); }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="font-display text-2xl">{editing ? 'Editar reunião' : 'Nova reunião'}</DialogTitle>
          <DialogDescription>Agende o encontro do clube. A pauta e a chamada são montadas dentro da reunião.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          <Field label="Título">
            <Input value={title} onChange={e => setTitle(e.target.value)} placeholder="Reunião Ordinária de Dezembro" autoFocus />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Tipo">
              <Select value={kind} onValueChange={setKind}>
                <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>{MEETING_KINDS.map(k => <SelectItem key={k} value={k}>{k}</SelectItem>)}</SelectContent>
              </Select>
            </Field>
            <Field label="Local">
              <Input value={location} onChange={e => setLocation(e.target.value)} placeholder="Sede do Clube" />
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Data"><Input type="date" value={date} onChange={e => setDate(e.target.value)} /></Field>
            <Field label="Hora"><Input type="time" value={time} onChange={e => setTime(e.target.value)} /></Field>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>Cancelar</Button>
          <Button onClick={submit} disabled={busy}>{busy && <Spinner />}{editing ? 'Salvar' : 'Criar reunião'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}