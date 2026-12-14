import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { ScrollText, ShieldAlert, Trash2, RefreshCw, LogIn, Send, Pencil, Plus, UserX } from 'lucide-react';
import { useClub } from '@/store';
import type { AuditEntry, SecurityEntry } from '@/types';
import { jsonInit, message, requestBackend } from '@/api';
import { ConfirmDialog, EmptyState, PageHeader, Pill, Spinner } from '@/components/common';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';

const fmt = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
const PAGE = 100;

type Tab = 'audit' | 'security';

const ACTION_LABEL: Record<string, string> = {
  login: 'Entrou',
  event_create: 'Criou evento', event_update: 'Editou evento', event_delete: 'Excluiu evento',
  rsvp_self: 'RSVP próprio', rsvp_override: 'RSVP de membro', rsvp_conferir: 'Conferiu presença',
  member_create: 'Criou membro', member_update: 'Editou membro', member_delete: 'Excluiu membro',
  user_create: 'Criou usuário', user_update: 'Editou usuário', user_delete: 'Excluiu usuário', user_invite_reset: 'Regerou convite',
  meeting_create: 'Criou reunião', meeting_update: 'Editou reunião', meeting_delete: 'Excluiu reunião',
  attendance_update: 'Marcou presença', attendance_bulk: 'Presença em massa', attendance_self: 'Presença própria',
  estoque_create: 'Criou item', estoque_update: 'Editou item', estoque_delete: 'Excluiu item',
  nota_create: 'Criou nota', nota_update: 'Editou nota', nota_delete: 'Excluiu nota',
  contas_update: 'Editou conta', mensalidade_update: 'Editou mensalidade', mensalidade_valor: 'Mudou valor da mensalidade',
  mensalidade_resumo_enviado: 'Enviou resumo no grupo Contas',
  whatsapp_send: 'Envio WhatsApp', email_send: 'Envio e-mail', flyer_delete: 'Excluiu panfleto',
  reminder_create: 'Agendou lembrete', reminder_delete: 'Removeu lembrete',
  data_seed: 'Carregou exemplos', logs_prune: 'Purgou logs',
};

const SECURITY_LABEL: Record<string, string> = {
  login_failed: 'Senha/e-mail inválido', rate_limited: 'Trava de tentativas',
  login_blocked: 'Conta bloqueada', forbidden: 'Permissão negada',
};

const ENTITY_LABEL: Record<string, string> = {
  event: 'evento', rsvp: 'rsvp', member: 'membro', user: 'usuário', meeting: 'reunião',
  attendance: 'presença', estoque: 'estoque', conta: 'conta', mensalidade: 'mensalidade',
  nota: 'nota', flyer: 'panfleto', agenda: 'agenda', system: 'sistema',
};

// A cor conta a natureza do ato antes de ler o texto: apagar e negação saltam, envio é âmbar.
function auditHue(action: string): string {
  if (action.includes('delete') || action === 'logs_prune') return 'var(--blood)';
  if (action.includes('whatsapp') || action.includes('email') || action.includes('invite')) return 'var(--amber)';
  if (action.includes('create') || action === 'login' || action === 'data_seed') return 'var(--acid)';
  return 'var(--steel)';
}
const securityHue = (event: string) => (event === 'forbidden' || event === 'rate_limited' ? 'var(--blood)' : 'var(--amber)');

function detailPairs(detail: Record<string, unknown> | null): string {
  if (!detail) return '';
  return Object.entries(detail)
    .filter(([, v]) => v !== null && v !== undefined)
    .map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(', ') : String(v)}`)
    .join(' · ');
}

export function LogsAdmin() {
  const { me } = useClub();
  const [tab, setTab] = useState<Tab>('audit');
  const [auditItems, setAuditItems] = useState<AuditEntry[]>([]);
  const [secItems, setSecItems] = useState<SecurityEntry[]>([]);
  const [hasMore, setHasMore] = useState<Record<Tab, boolean>>({ audit: false, security: false });
  const [known, setKnown] = useState<Record<Tab, string[]>>({ audit: [], security: [] });
  const [filter, setFilter] = useState<Record<Tab, string>>({ audit: 'todos', security: 'todos' });
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [more, setMore] = useState(false);
  const [pruning, setPruning] = useState(false);
  const [confirmPrune, setConfirmPrune] = useState(false);
  const requestSeq = useRef(0);

  const query = (kind: Tab, params: string) =>
    requestBackend(`/api/admin/${kind === 'audit' ? 'audit' : 'security'}?limit=${PAGE}${params}`);

  const refresh = useCallback(async () => {
    const seq = ++requestSeq.current;
    setLoading(true);
    try {
      const a = filter.audit === 'todos' ? '' : `&action=${encodeURIComponent(filter.audit)}`;
      const s = filter.security === 'todos' ? '' : `&event=${encodeURIComponent(filter.security)}`;
      const [auditRes, secRes] = await Promise.all([query('audit', a), query('security', s)]);
      if (seq !== requestSeq.current) return;
      const auditList: AuditEntry[] = auditRes?.items ?? [];
      const secList: SecurityEntry[] = secRes?.items ?? [];
      setAuditItems(auditList);
      setSecItems(secList);
      setHasMore({ audit: !!auditRes?.has_more, security: !!secRes?.has_more });
      setKnown(prev => ({
        audit: [...new Set([...prev.audit, ...auditList.map(i => i.action)])].sort(),
        security: [...new Set([...prev.security, ...secList.map(i => i.event)])].sort(),
      }));
    } catch (e) {
      if (seq === requestSeq.current) toast.error(message(e));
    } finally {
      if (seq === requestSeq.current) setLoading(false);
    }
  }, [filter]);

  useEffect(() => { void refresh(); }, [refresh]);

  const loadMore = async () => {
    const cursor = tab === 'audit' ? auditItems.at(-1)?.created_at : secItems.at(-1)?.created_at;
    if (!cursor) return;
    setMore(true);
    try {
      if (tab === 'audit') {
        const f = filter.audit === 'todos' ? '' : `&action=${encodeURIComponent(filter.audit)}`;
        const res = await query('audit', `&before=${encodeURIComponent(cursor)}${f}`);
        const items: AuditEntry[] = res?.items ?? [];
        setAuditItems(prev => [...prev, ...items]);
        setHasMore(prev => ({ ...prev, audit: !!res?.has_more }));
        setKnown(prev => ({ ...prev, audit: [...new Set([...prev.audit, ...items.map(i => i.action)])].sort() }));
      } else {
        const f = filter.security === 'todos' ? '' : `&event=${encodeURIComponent(filter.security)}`;
        const res = await query('security', `&before=${encodeURIComponent(cursor)}${f}`);
        const items: SecurityEntry[] = res?.items ?? [];
        setSecItems(prev => [...prev, ...items]);
        setHasMore(prev => ({ ...prev, security: !!res?.has_more }));
        setKnown(prev => ({ ...prev, security: [...new Set([...prev.security, ...items.map(i => i.event)])].sort() }));
      }
    } catch (e) { toast.error(message(e)); }
    finally { setMore(false); }
  };

  const purge = async () => {
    setPruning(true);
    try {
      const res = await requestBackend('/api/admin/logs/prune', jsonInit('POST', {}));
      toast.success(res?.purged ? `${res.purged} registro(s) anteriores a 90 dias removido(s).` : 'Nenhum registro acima de 90 dias.');
      await refresh();
    } catch (e) { toast.error(message(e)); }
    finally { setPruning(false); setConfirmPrune(false); }
  };

  const term = search.trim().toLowerCase();
  const matchAudit = (e: AuditEntry) => !term
    || [e.actor_name, e.action, e.entity, e.entity_id].some(v => String(v ?? '').toLowerCase().includes(term));
  const matchSecurity = (e: SecurityEntry) => !term
    || [e.event, e.email, e.ip, e.route].some(v => String(v ?? '').toLowerCase().includes(term));

  const shownAudit = auditItems.filter(matchAudit);
  const shownSecurity = secItems.filter(matchSecurity);
  const count = tab === 'audit' ? shownAudit.length : shownSecurity.length;

  return (
    <div className="animate-fade-up">
      <PageHeader title="Logs" subtitle="O que a liderança alterou na central e as tentativas de acesso recusadas."
        actions={<>
          <Button variant="ghost" size="sm" onClick={() => void refresh()} disabled={loading}><RefreshCw className="size-4" /> Atualizar</Button>
          <Button variant="outline" size="sm" onClick={() => setConfirmPrune(true)}><Trash2 className="size-4 text-blood-bright" /> Purgar &gt;90 dias</Button>
        </>} />

      <Tabs value={tab} onValueChange={v => setTab(v as Tab)}>
        <TabsList className="mb-4 w-full justify-start gap-1 overflow-x-auto sm:w-fit">
          <TabsTrigger value="audit" className="min-w-0 justify-center px-2 text-[13px] sm:gap-2 sm:text-sm">
            <ScrollText className="hidden size-4 sm:block" /> Auditoria <span className="rounded-full bg-muted px-1.5 text-xs">{auditItems.length}</span>
          </TabsTrigger>
          <TabsTrigger value="security" className="min-w-0 justify-center px-2 text-[13px] sm:gap-2 sm:text-sm">
            <ShieldAlert className="hidden size-4 sm:block" /> Segurança <span className="rounded-full bg-muted px-1.5 text-xs">{secItems.length}</span>
          </TabsTrigger>
        </TabsList>

        <Card className="mb-4 flex-row flex-wrap items-center gap-3 py-0 [&>*]:py-3">
          <Input value={search} onChange={e => setSearch(e.target.value)} placeholder="Buscar por autor, ação, IP…" className="min-w-[200px] flex-1" />
          <Select value={filter[tab]} onValueChange={v => setFilter(prev => ({ ...prev, [tab]: v }))}>
            <SelectTrigger className="w-full min-w-[190px] sm:w-[240px]"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="todos">{tab === 'audit' ? 'Todas as ações' : 'Todos os eventos'}</SelectItem>
              {known[tab].map(k => <SelectItem key={k} value={k}>{(tab === 'audit' ? ACTION_LABEL : SECURITY_LABEL)[k] ?? k}</SelectItem>)}
            </SelectContent>
          </Select>
          <span className="text-xs text-muted-foreground">{loading ? 'carregando…' : `${count} registro(s) na tela`}</span>
        </Card>

        {loading
          ? <div className="grid place-items-center py-16"><Spinner className="text-amber" /></div>
          : count === 0
            ? <EmptyState icon={tab === 'audit' ? <ScrollText className="size-6" /> : <ShieldAlert className="size-6" />}
                title={tab === 'audit' ? 'Nenhuma ação registrada' : 'Nada bloqueado por enquanto'}
                hint={tab === 'audit' ? 'O histórico começa a aparecer conforme a liderança edita eventos, membros, contas e usuários.' : 'Tentativas de senha errada, excesso de acessos e permissões negadas aparecem aqui.'} />
            : <>
              {tab === 'audit'
                ? <div className="grid gap-2.5">{shownAudit.map(e => (
                  <div key={e.id} className="panel flex flex-wrap items-start gap-3 p-3.5" style={{ borderLeft: `3px solid ${auditHue(e.action)}` }}>
                    <span className="grid size-9 shrink-0 place-items-center rounded-lg" style={{ background: `color-mix(in srgb, ${auditHue(e.action)} 14%, transparent)`, color: auditHue(e.action) }}>
                      {auditIcon(e.action)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-bone">{e.actor_name ?? 'Conta removida'}</span>
                        {e.actor_id && e.actor_id === me?.id && <Pill hue="var(--steel)">você</Pill>}
                        <Pill hue={auditHue(e.action)}>{ACTION_LABEL[e.action] ?? e.action}</Pill>
                        <span className="text-xs uppercase tracking-wide text-muted-foreground">{ENTITY_LABEL[e.entity] ?? e.entity}</span>
                      </div>
                      <div className="mt-1 truncate text-xs text-muted-foreground">{fmt.format(new Date(e.created_at))}{e.entity_id ? ` · ${e.entity_id.slice(0, 8)}` : ''}</div>
                      {e.detail && <Detail pairs={detailPairs(e.detail)} raw={JSON.stringify(e.detail, null, 2)} />}
                    </div>
                  </div>
                ))}</div>
                : <div className="grid gap-2.5">{shownSecurity.map(e => (
                  <div key={e.id} className="panel flex flex-wrap items-start gap-3 p-3.5" style={{ borderLeft: `3px solid ${securityHue(e.event)}` }}>
                    <span className="grid size-9 shrink-0 place-items-center rounded-lg" style={{ background: `color-mix(in srgb, ${securityHue(e.event)} 14%, transparent)`, color: securityHue(e.event) }}>
                      <ShieldAlert className="size-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Pill hue={securityHue(e.event)}>{SECURITY_LABEL[e.event] ?? e.event}</Pill>
                        <span className="truncate text-sm text-bone">{e.email ?? (e.user_id ? 'usuário do clube' : 'sem identificação')}</span>
                      </div>
                      <div className="mt-1 truncate text-xs text-muted-foreground">
                        {fmt.format(new Date(e.created_at))}{e.route ? ` · ${e.route}` : ''}{e.ip ? ` · ${e.ip.split(',')[0].trim()}` : ''}{e.client ? ` · ${e.client}` : ''}
                      </div>
                      {e.detail && <Detail pairs={detailPairs(e.detail)} raw={JSON.stringify(e.detail, null, 2)} />}
                    </div>
                  </div>
                ))}</div>}
              {(tab === 'audit' ? hasMore.audit : hasMore.security) && !term && (
                <div className="mt-4 grid place-items-center">
                  <Button variant="outline" onClick={() => void loadMore()} disabled={more}>
                    {more ? <Spinner /> : <Plus className="size-4" />} Carregar mais
                  </Button>
                </div>
              )}
            </>}
      </Tabs>

      <ConfirmDialog open={confirmPrune} onOpenChange={setConfirmPrune} destructive
        title="Purgar registros anteriores a 90 dias?"
        description="As linhas de auditoria e segurança mais antigas que 90 dias são apagadas do banco. O histórico recente continua intacto."
        confirmLabel="Purgar antigos"
        onConfirm={() => void purge()} />
    </div>
  );
}

function Detail({ pairs, raw }: { pairs: string; raw: string }) {
  return (
    <details className="mt-1.5 text-xs text-muted-foreground">
      <summary className="cursor-pointer select-none hover:text-amber">{pairs || 'detalhes'}</summary>
      <pre className="mt-1.5 overflow-x-auto rounded-md border border-border bg-muted/30 p-2 font-mono text-[11px] leading-relaxed">{raw}</pre>
    </details>
  );
}

function auditIcon(action: string) {
  if (action === 'login') return <LogIn className="size-4" />;
  if (action.includes('whatsapp') || action.includes('email') || action.includes('invite')) return <Send className="size-4" />;
  if (action.includes('delete') || action === 'logs_prune') return <UserX className="size-4" />;
  if (action.includes('create')) return <Plus className="size-4" />;
  if (action.includes('update')) return <Pencil className="size-4" />;
  return <ScrollText className="size-4" />;
}
