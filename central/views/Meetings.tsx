import { useMemo, useState } from 'react';
import { Plus, Search, Play, Pencil, Trash2, ChevronRight, MapPin, Clock, Gavel, X, ArrowUpDown } from 'lucide-react';
import { useClub } from '@/store';
import type { Meeting, MeetingStatus } from '@/types';
import { MEETING_STATUS_META, fmtDateTime, kindHue } from '@/lib/format';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { cn } from '@/lib/utils';
import { ConfirmDialog, EmptyState, KindTag, PageHeader, Pill } from '@/components/common';
import { MeetingDialog } from '@/components/MeetingDialog';

const FILTERS: { key: string; label: string }[] = [
  { key: 'Todas', label: 'Todas' }, { key: 'agendada', label: 'Agendadas' },
  { key: 'em_andamento', label: 'Em andamento' }, { key: 'encerrada', label: 'Encerradas' }, { key: 'cancelada', label: 'Canceladas' },
];

export function Meetings({ onOpen }: { onOpen: (id: string) => void }) {
  const { meetings, deleteMeeting, canEdit } = useClub();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('Todas');
  const [asc, setAsc] = useState(false);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [dialog, setDialog] = useState<{ open: boolean; editing?: Meeting | null }>({ open: false });
  const [confirm, setConfirm] = useState<{ ids: string[] } | null>(null);

  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    return meetings
      .filter(m => (filter === 'Todas' || m.status === filter) && (!q || `${m.title} ${m.location ?? ''} ${m.kind}`.toLowerCase().includes(q)))
      .sort((a, b) => (a.scheduled_at < b.scheduled_at ? -1 : 1) * (asc ? 1 : -1));
  }, [meetings, query, filter, asc]);

  const toggle = (id: string) => setChecked(prev => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });

  return (
    <div className="animate-fade-up">
      <PageHeader title="Reuniões" subtitle="Ata, pauta e chamada de presença em uma única estrutura."
        actions={canEdit ? <Button onClick={() => setDialog({ open: true, editing: null })}><Plus className="size-4" /> Nova reunião</Button> : undefined} />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="relative min-w-[180px] flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={query} onChange={e => setQuery(e.target.value)} placeholder="Buscar reunião…" className="pl-9" />
        </div>
        <Button variant="outline" size="sm" onClick={() => setAsc(a => !a)}><ArrowUpDown className="size-4" /> {asc ? 'Mais antigas' : 'Mais recentes'}</Button>
      </div>
      <div className="mb-4 flex flex-wrap gap-1.5">
        {FILTERS.map(f => (
          <button key={f.key} onClick={() => setFilter(f.key)}
            className={cn('rounded-full border px-3 py-1 text-xs font-semibold transition-colors',
              filter === f.key ? 'border-amber bg-amber/15 text-amber' : 'border-border text-muted-foreground hover:text-bone')}>
            {f.label}
          </button>
        ))}
      </div>

      {canEdit && checked.size > 0 && (
        <div className="mb-3 flex items-center justify-between gap-3 rounded-lg border border-amber/40 bg-amber/10 px-3 py-2 text-sm">
          <span className="text-bone">{checked.size} selecionada(s)</span>
          <div className="flex gap-2">
            <Button variant="ghost" size="sm" onClick={() => setChecked(new Set())}><X className="size-4" /> Limpar</Button>
            <Button variant="destructive" size="sm" onClick={() => setConfirm({ ids: [...checked] })}><Trash2 className="size-4" /> Excluir</Button>
          </div>
        </div>
      )}

      {list.length === 0
        ? <EmptyState icon={<Gavel className="size-6" />} title="Nenhuma reunião por aqui" hint={canEdit ? 'Crie a primeira reunião do clube para montar a pauta e a chamada.' : 'O administrador ainda não criou reuniões.'}
            action={canEdit ? <Button onClick={() => setDialog({ open: true, editing: null })}><Plus className="size-4" /> Nova reunião</Button> : undefined} />
        : <div className="grid gap-2.5">
            {list.map(m => {
              const meta = MEETING_STATUS_META[m.status as MeetingStatus];
              const live = m.status === 'em_andamento';
              return (
                <div key={m.id} className={cn('panel group flex items-center gap-3 p-3.5 transition-colors hover:border-amber/40', live && 'ember-border border-blood/50', checked.has(m.id) && 'border-amber/60 bg-amber/5')}>
                  {canEdit && <Checkbox checked={checked.has(m.id)} onCheckedChange={() => toggle(m.id)} aria-label={`Selecionar ${m.title}`} />}
                  <button onClick={() => onOpen(m.id)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
                    <span className="grid size-11 shrink-0 place-items-center rounded-xl" style={{ background: `color-mix(in srgb, ${kindHue(m.kind)} 15%, transparent)`, color: kindHue(m.kind) }}>
                      {live ? <Play className="size-5" /> : <Gavel className="size-5" />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-2">
                        <span className="truncate font-semibold text-bone">{m.title}</span>
                        <KindTag kind={m.kind} />
                      </span>
                      <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                        <span className="inline-flex items-center gap-1"><Clock className="size-3" />{fmtDateTime(m.scheduled_at)}</span>
                        {m.location && <span className="inline-flex items-center gap-1"><MapPin className="size-3" />{m.location}</span>}
                      </span>
                    </span>
                  </button>
                  <Pill hue={meta.hue} pulse={live}>{meta.label}</Pill>
                  <div className="flex shrink-0 items-center gap-1">
                    {canEdit && <Button variant="ghost" size="icon-xs" aria-label="Editar" onClick={() => setDialog({ open: true, editing: m })}><Pencil /></Button>}
                    {canEdit && <Button variant="ghost" size="icon-xs" aria-label="Excluir" className="text-danger hover:text-danger" onClick={() => setConfirm({ ids: [m.id] })}><Trash2 /></Button>}
                    <Button variant="ghost" size="icon-xs" aria-label="Abrir reunião" onClick={() => onOpen(m.id)}><ChevronRight /></Button>
                  </div>
                </div>
              );
            })}
          </div>}

      <MeetingDialog open={dialog.open} onOpenChange={v => setDialog(d => ({ ...d, open: v }))} editing={dialog.editing} onCreated={m => onOpen(m.id)} />
      <ConfirmDialog open={!!confirm} onOpenChange={v => !v && setConfirm(null)} destructive
        title={confirm && confirm.ids.length > 1 ? `Excluir ${confirm.ids.length} reuniões?` : 'Excluir reunião?'}
        description="A reunião, a pauta e a chamada serão removidas. Esta ação não pode ser desfeita."
        confirmLabel="Excluir"
        onConfirm={() => { if (!confirm) return; const ids = confirm.ids; setConfirm(null); setChecked(new Set()); ids.forEach(id => void deleteMeeting(id)); }} />
    </div>
  );
}