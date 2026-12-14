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
import { Switch } from '@/components/ui/switch';
import { Field, Spinner } from '@/components/common';

export type EventDraft = { title?: string; kind?: string; location?: string | null; meetup_location?: string | null; meetup_time?: string | null; event_date?: string; start_time?: string | null; end_time?: string | null; description?: string | null; source?: 'manual' | 'ia'; flyer_id?: string | null; fixado?: boolean };

export function EventDialog({ open, onOpenChange, editing, prefill, defaultDate }: { open: boolean; onOpenChange: (v: boolean) => void; editing?: ClubEvent | null; prefill?: EventDraft | null; defaultDate?: string }) {
  const { createEvent, updateEvent } = useClub();
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState<string>('Festa');
  const [location, setLocation] = useState('');
  const [meetupLocation, setMeetupLocation] = useState('');
  const [meetupTime, setMeetupTime] = useState('');
  const [date, setDate] = useState(defaultDate || toDateStr(new Date()));
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [description, setDescription] = useState('');
  const [fixado, setFixado] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    const src = editing || prefill;
    setTitle(src?.title ?? ''); setKind(src?.kind ?? 'Festa'); setLocation(src?.location ?? '');
    setMeetupLocation(src?.meetup_location ?? ''); setMeetupTime(src?.meetup_time ?? '');
    setDate(editing?.event_date || prefill?.event_date || defaultDate || toDateStr(new Date()));
    setStart(src?.start_time ?? ''); setEnd(src?.end_time ?? ''); setDescription(src?.description ?? '');
    setFixado(src?.fixado === true);
  }, [open, editing, prefill, defaultDate]);

  const submit = async () => {
    if (!title.trim()) { toast.error('Informe o nome do evento.'); return; }
    if (!date) { toast.error('Escolha a data do evento.'); return; }
    setBusy(true);
    try {
      const data = {
        title: title.trim(), kind, location: location.trim() || null, event_date: date,
        meetup_location: meetupLocation.trim() || null, meetup_time: meetupTime || null,
        start_time: start || null, end_time: end || null, description: description.trim() || null,
        fixado,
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
          <div className="rounded-lg border border-border bg-muted/20 p-3">
            <span className="mb-2 block text-xs font-semibold uppercase tracking-wide text-amber">Para ir ao evento</span>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Ponto de encontro">
                <Input value={meetupLocation} onChange={e => setMeetupLocation(e.target.value)} placeholder="Ex.: Sede do Clube" />
              </Field>
              <Field label="Hora do encontro">
                <Input type="time" value={meetupTime} onChange={e => setMeetupTime(e.target.value)} />
              </Field>
            </div>
            <span className="mt-2 block text-xs text-muted-foreground/80">De onde e que horas a turma sai junta. Opcional — vai junto no WhatsApp e no e-mail.</span>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Início"><Input type="time" value={start} onChange={e => setStart(e.target.value)} /></Field>
            <Field label="Término"><Input type="time" value={end} onChange={e => setEnd(e.target.value)} /></Field>
          </div>
          <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-muted/30 px-3 py-2.5">
            <div>
              <div className="text-sm font-medium text-bone">Data fixada</div>
              <div className="text-xs text-muted-foreground">Avisa o grupo no WhatsApp e manda a agenda por e-mail. Festa sempre avisa; os outros tipos só quando estiverem fixados.</div>
            </div>
            <Switch checked={fixado} onCheckedChange={setFixado} />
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