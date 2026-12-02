import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { useClub } from '@/store';
import { EVENT_KINDS, type ClubEvent } from '@/types';
import { toDateStr } from '@/lib/format';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Field, Spinner } from '@/components/common';

export type EventDraft = { title?: string; kind?: string; location?: string | null; event_date?: string; start_time?: string | null; end_time?: string | null; description?: string | null; source?: 'manual' | 'ia'; flyer_id?: string | null };

export function EventDialog({ open, onOpenChange, editing, prefill, defaultDate }: { open: boolean; onOpenChange: (v: boolean) => void; editing?: ClubEvent | null; prefill?: EventDraft | null; defaultDate?: string }) {
  const { createEvent, updateEvent } = useClub();
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState<string>('Festa');
  const [location, setLocation] = useState('');
  const [date, setDate] = useState(defaultDate || toDateStr(new Date()));
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [description, setDescription] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    const src = editing || prefill;
    setTitle(src?.title ?? ''); setKind(src?.kind ?? 'Festa'); setLocation(src?.location ?? '');
    setDate(editing?.event_date || prefill?.event_date || defaultDate || toDateStr(new Date()));
    setStart(src?.start_time ?? ''); setEnd(src?.end_time ?? ''); setDescription(src?.description ?? '');
  }, [open, editing, prefill, defaultDate]);

  const submit = async () => {
    if (!title.trim()) { toast.error('Informe o nome do evento.'); return; }
    if (!date) { toast.error('Escolha a data do evento.'); return; }
    setBusy(true);
    try {
      const data = {
        title: title.trim(), kind, location: location.trim() || null, event_date: date,
        start_time: start || null, end_time: end || null, description: description.trim() || null,
      };
      if (editing) await updateEvent(editing.id, data);
      else await createEvent({ ...data, source: prefill?.source ?? 'manual', flyer_id: prefill?.flyer_id ?? null });
      onOpenChange(false);
    } catch { /* toast no store */ }
    finally { setBusy(false); }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="font-display text-2xl">{editing ? 'Editar evento' : 'Novo evento'}</DialogTitle>
          <DialogDescription>{prefill?.source === 'ia' ? 'Dados lidos do panfleto pela IA. Revise antes de salvar.' : 'Marque um evento no calendário do clube.'}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          <Field label="Nome do evento">
            <Input value={title} onChange={e => setTitle(e.target.value)} placeholder="Aniversário do Clube" autoFocus />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Tipo">
              <Select value={kind} onValueChange={setKind}>
                <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>{EVENT_KINDS.map(k => <SelectItem key={k} value={k}>{k}</SelectItem>)}</SelectContent>
              </Select>
            </Field>
            <Field label="Data"><Input type="date" value={date} onChange={e => setDate(e.target.value)} /></Field>
          </div>
          <Field label="Local">
            <Input value={location} onChange={e => setLocation(e.target.value)} placeholder="Sede do Clube / endereço" />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Início"><Input type="time" value={start} onChange={e => setStart(e.target.value)} /></Field>
            <Field label="Término"><Input type="time" value={end} onChange={e => setEnd(e.target.value)} /></Field>
          </div>
          <Field label="Descrição / atrações">
            <Textarea value={description} onChange={e => setDescription(e.target.value)} rows={3} placeholder="Banda ao vivo, churrasco, entrada com colete..." />
          </Field>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>Cancelar</Button>
          <Button onClick={submit} disabled={busy}>{busy && <Spinner />}{editing ? 'Salvar' : 'Adicionar à agenda'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}