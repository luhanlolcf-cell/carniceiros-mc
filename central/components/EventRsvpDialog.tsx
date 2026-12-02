import { useMemo, useState } from 'react';
import { Search, Users } from 'lucide-react';
import { useClub } from '@/store';
import type { ClubEvent } from '@/types';
import { fmtLongDateStr } from '@/lib/format';
import { Avatar, Pill, Spinner } from '@/components/common';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';

const ROLE_HUE: Record<string, string> = {
  'DIRETORIA/PRESIDENTE': 'var(--blood)', 'DIRETOR/VICE-PRESIDENTE': 'var(--amber)', 'CONSELHO/SECRETARIO': 'var(--steel)',
  'DIRETORIA/FINANCEIRO': 'var(--acid)', 'DIRETORIA/DISCIPLINA': 'var(--rust)', 'CONSELHO/MANUTENÇÃO': 'var(--magenta)',
  'CONSELHO/ESTOQUE': 'var(--violet)', 'FULL PATCH/MENSALIDADE': 'var(--teal)', 'FULL PATCH': 'var(--tan)',
  'HALF PATCH': 'var(--steel)', 'PROSPECT': 'var(--violet)',
};

export function EventRsvpDialog({ open, onOpenChange, event }: {
  open: boolean; onOpenChange: (v: boolean) => void; event: ClubEvent | null;
}) {
  const { members, rsvps, setMemberRsvp } = useClub();
  const [query, setQuery] = useState('');
  const [pending, setPending] = useState<Set<string>>(new Set());

  const confirmed = useMemo(() => {
    const set = new Set<string>();
    if (event) for (const r of rsvps) if (r.event_id === event.id && r.status === 'confirmado') set.add(r.member_id);
    return set;
  }, [rsvps, event?.id]);

  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    return members.filter(m => m.active && (!q || `${m.name} ${m.nickname ?? ''} ${m.role}`.toLowerCase().includes(q)));
  }, [members, query]);

  const toggle = async (memberId: string) => {
    if (!event || pending.has(memberId)) return;
    const next = confirmed.has(memberId) ? 'remover' : 'confirmado';
    setPending(prev => new Set(prev).add(memberId));
    try { await setMemberRsvp(event.id, memberId, next); }
    catch { /* o store já exibe o erro */ }
    finally { setPending(prev => { const n = new Set(prev); n.delete(memberId); return n; }); }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="font-display text-2xl">Presenças confirmadas</DialogTitle>
          <DialogDescription>
            {event ? <><strong className="text-bone">{event.title}</strong> · {fmtLongDateStr(event.event_date)}. Marque quem avisou que vai; a lista entra no resumo enviado ao grupo.</> : 'Marque os membros que estarão presentes.'}
          </DialogDescription>
        </DialogHeader>

        <div className="flex items-center justify-between gap-2">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={query} onChange={e => setQuery(e.target.value)} placeholder="Buscar membro…" className="pl-9" />
          </div>
          <Pill hue="var(--acid)">{confirmed.size} confirmado(s)</Pill>
        </div>

        {list.length === 0
          ? <div className="grid place-items-center gap-2 rounded-lg border border-border bg-muted/20 px-4 py-10 text-center text-sm text-muted-foreground">
              <Users className="size-6 text-amber" /> Nenhum membro ativo encontrado.
            </div>
          : <ScrollArea className="h-[320px] pr-3">
              <div className="grid gap-1.5">
                {list.map(m => {
                  const isConfirmed = confirmed.has(m.id);
                  const busy = pending.has(m.id);
                  return (
                    <label key={m.id} className={cn('flex cursor-pointer items-center gap-3 rounded-lg border p-2.5 transition-colors', isConfirmed ? 'border-acid/40 bg-acid/5' : 'border-border hover:border-amber/40')}>
                      <Checkbox checked={isConfirmed} disabled={busy} onCheckedChange={() => void toggle(m.id)} aria-label={`Confirmar presença de ${m.name}`} />
                      <Avatar name={m.nickname || m.name} size={36} hue={ROLE_HUE[m.role] || 'var(--tan)'} />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-semibold text-bone">{m.name}</div>
                        <div className="truncate text-[11px] font-bold uppercase tracking-wide" style={{ color: ROLE_HUE[m.role] || 'var(--tan)' }}>{m.role}</div>
                      </div>
                      {busy ? <Spinner className="size-4 text-muted-foreground" /> : isConfirmed ? <Pill hue="var(--acid)">Vai</Pill> : null}
                    </label>
                  );
                })}
              </div>
            </ScrollArea>}

        <DialogFooter>
          <Button onClick={() => onOpenChange(false)}>Fechar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}