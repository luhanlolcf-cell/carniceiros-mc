import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';

export const JUSTIFICATIVA_MAX = 280;

// Motivo escrito pelo próprio membro: obrigatório na reunião, opcional no evento e sempre possível depois da falta.
export function PresenceReasonDialog({
  open, onOpenChange, meetingTitle, onSubmit,
  title = 'Justificar ausência',
  description = 'Conte o motivo para a diretoria e para o grupo do WhatsApp.',
  submitLabel = 'Registrar ausência',
  hint = 'o registro fica como ausente',
  required = true,
  initial = '',
  destructive = true,
}: {
  open: boolean; onOpenChange: (v: boolean) => void; meetingTitle: string;
  onSubmit: (justificativa: string) => Promise<void> | void;
  title?: string; description?: string; submitLabel?: string; hint?: string;
  required?: boolean; initial?: string; destructive?: boolean;
}) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => { if (open) { setText(initial); setBusy(false); } }, [open]);

  const value = text.trim();

  const submit = async () => {
    if ((required && !value) || busy) return;
    setBusy(true);
    try {
      await onSubmit(value);
      onOpenChange(false);
    } catch { setBusy(false); /* o store já exibe o erro */ }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="font-display text-2xl">{title}</DialogTitle>
          <DialogDescription>
            {meetingTitle ? <>{description} <strong className="text-bone">{meetingTitle}</strong></> : description}
          </DialogDescription>
        </DialogHeader>
        <Textarea
          value={text}
          maxLength={JUSTIFICATIVA_MAX}
          onChange={e => setText(e.target.value)}
          placeholder="Ex.: viagem de trabalho naquele dia."
          className="min-h-28"
          aria-label={title}
        />
        <div className="flex items-center justify-between text-[11px] text-muted-foreground">
          <span>{value.length}/{JUSTIFICATIVA_MAX} caracteres</span>
          {hint && <span className="inline-flex items-center gap-1"><X className="size-3" /> {hint}</span>}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={busy}>Voltar</Button>
          <Button variant={destructive ? 'destructive' : 'default'} onClick={() => void submit()} disabled={(required && !value) || busy}>{submitLabel}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}