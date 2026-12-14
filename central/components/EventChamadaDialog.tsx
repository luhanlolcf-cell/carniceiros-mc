import { useMemo, useState } from 'react';
import { MessageCircle, Search, Users, X } from 'lucide-react';
import { toast } from 'sonner';
import { useClub } from '@/store';
import { jsonInit, message, requestBackend } from '@/api';
import type { ClubEvent, PresencaReal } from '@/types';
import { PRESENCA_REAL_META, cargoHue, fmtLongDateStr, memberLabel } from '@/lib/format';
import { Avatar, Pill, Spinner } from '@/components/common';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';

export function EventChamadaDialog({ open, onOpenChange, event }: {
  open: boolean; onOpenChange: (v: boolean) => void; event: ClubEvent | null;
}) {
  const { members, rsvps, conferRsvp } = useClub();
  const [query, setQuery] = useState('');
  const [pending, setPending] = useState<Set<string>>(new Set());
  const [sending, setSending] = useState(false);

  const rows = useMemo(() => {
    const map = new Map<string, (typeof rsvps)[number]>();
    if (event) for (const r of rsvps) if (r.event_id === event.id) map.set(r.member_id, r);
    return map;
  }, [rsvps, event?.id]);

  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    return members.filter(m => m.active && (!q || `${m.name} ${m.nickname ?? ''} ${memberLabel(m)}`.toLowerCase().includes(q)));
  }, [members, query]);

  const marcados = useMemo(() => {
    let foi = 0, faltou = 0;
    for (const r of rows.values()) {
      if (r.presenca_real === 'foi') foi += 1;
      else if (r.presenca_real === 'nao_foi') faltou += 1;
    }
    return { foi, faltou };
  }, [rows]);

  const marcar = async (memberId: string, real: PresencaReal | 'limpar') => {
    if (!event || pending.has(memberId)) return;
    setPending(prev => new Set(prev).add(memberId));
    try { await conferRsvp(event.id, memberId, real); }
    catch { /* o store já exibe o erro */ }
    finally { setPending(prev => { const n = new Set(prev); n.delete(memberId); return n; }); }
  };

  const enviar = async () => {
    if (!event) return;
    setSending(true);
    try {
      const r = await requestBackend(`/api/events/${event.id}/whatsapp`, jsonInit('POST', {}));
      toast.success(r.conferida
        ? `Presença conferida enviada ao grupo (${r.count} no local).`
        : `Evento enviado ao grupo com ${r.count} confirmado(s).`);
    } catch (e) {
      toast.error(message(e));
    } finally {
      setSending(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="font-display text-2xl">Conferir presença</DialogTitle>
          <DialogDescription>
            {event
              ? <><strong className="text-bone">{event.title}</strong> · {fmtLongDateStr(event.event_date)} — marque quem realmente foi: quem avisou que ia e não apareceu fica no histórico.</>
              : 'Marque quem realmente foi ao evento.'}
          </DialogDescription>
        </DialogHeader>

        <div className="flex items-center justify-between gap-2">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={query} onChange={e => setQuery(e.target.value)} placeholder="Buscar membro…" className="pl-9" />
          </div>
          <Pill hue="var(--acid)">{marcados.foi} {marcados.foi === 1 ? 'foi' : 'foram'}</Pill>
          <Pill hue="var(--blood)">{marcados.faltou} {marcados.faltou === 1 ? 'faltou' : 'faltaram'}</Pill>
        </div>

        {list.length === 0
          ? <div className="grid place-items-center gap-2 rounded-lg border border-border bg-muted/20 px-4 py-10 text-center text-sm text-muted-foreground">
              <Users className="size-6 text-amber" /> Nenhum membro ativo encontrado.
            </div>
          : <ScrollArea className="h-[340px] pr-3">
              <div className="grid gap-1.5">
                {list.map(m => {
                  const r = rows.get(m.id);
                  const real = r?.presenca_real ?? null;
                  const noShow = r?.status === 'confirmado' && real === 'nao_foi';
                  const busy = pending.has(m.id);
                  return (
                    <div key={m.id} className={cn('rounded-lg border p-2.5 transition-colors', noShow ? 'border-blood/50 bg-blood/5' : real ? 'border-border bg-muted/20' : 'border-border')}>
                      <div className="flex items-center gap-2.5">
                        <Avatar name={m.nickname || m.name} size={32} hue={cargoHue(m.cargo)} />
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-sm font-semibold text-bone">{m.name}</div>
                          <div className="truncate text-[10px] font-bold uppercase tracking-wide" style={{ color: cargoHue(m.cargo) }}>{memberLabel(m)}</div>
                        </div>
                        {busy ? <Spinner className="size-4 text-muted-foreground" /> : real ? <Pill hue={PRESENCA_REAL_META[real].hue}>{PRESENCA_REAL_META[real].label}</Pill> : null}
                      </div>

                      <div className="mt-1.5 flex items-center gap-1.5">
                        <Button
                          size="xs"
                          variant={real === 'foi' ? 'default' : 'outline'}
                          className={cn(real === 'foi' && 'bg-acid text-black hover:bg-acid/90')}
                          disabled={busy}
                          onClick={() => void marcar(m.id, real === 'foi' ? 'limpar' : 'foi')}
                        >Foi</Button>
                        <Button
                          size="xs"
                          variant={real === 'nao_foi' ? 'destructive' : 'outline'}
                          disabled={busy}
                          onClick={() => void marcar(m.id, real === 'nao_foi' ? 'limpar' : 'nao_foi')}
                        >Não foi</Button>
                        {real && <Button size="icon-xs" variant="ghost" disabled={busy} onClick={() => void marcar(m.id, 'limpar')} aria-label={`Limpar conferência de ${m.name}`}><X /></Button>}
                        <span className="ml-auto truncate text-[10px] text-muted-foreground">
                          {noShow ? 'Avisou que ia e faltou' : r?.status === 'confirmado' ? 'Avisou que ia' : r?.status === 'ausente' ? 'Avisou que não ia' : 'Sem aviso'}
                        </span>
                      </div>

                      {r?.justificativa && (
                        <p className="mt-1.5 text-[11px] leading-snug text-muted-foreground">
                          <span className="font-semibold text-bone">Motivo:</span> {r.justificativa}
                          {r.justificativa_tardia && <span className="ml-1 font-bold uppercase tracking-wide text-amber">tardia</span>}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            </ScrollArea>}

        <DialogFooter>
          <Button variant="outline" disabled={sending || pending.size > 0 || marcados.foi + marcados.faltou === 0} onClick={() => void enviar()}
            title="Envia só este evento, com a lista conferida, para o grupo Auto-agenda">
            {sending ? <Spinner className="size-4 text-amber" /> : <MessageCircle className="size-4 text-acid" />} Enviar no WhatsApp
          </Button>
          <Button onClick={() => onOpenChange(false)}>Fechar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}