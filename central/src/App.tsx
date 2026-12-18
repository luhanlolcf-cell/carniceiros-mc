import { Component, useEffect, useState, type ReactNode } from 'react';
import { AlertTriangle, LayoutDashboard, Gavel, CalendarDays, Receipt, Package, Users, UserCog, RefreshCw, LogOut, Database, UserRound, Wallet, Download, Smartphone, ScrollText, BellRing, Wine, BookOpen, ClipboardCheck, Briefcase, ShieldCheck, Palette } from 'lucide-react';
import { ClubProvider, useClub } from '@/store';
import { Toaster } from '@/components/ui/sonner';
import { Button } from '@/components/ui/button';
import { Spinner, UserAvatar, photoSrc } from '@/components/common';
import { ProfileDialog } from '@/components/ProfileDialog';
import { TemaDialog } from '@/components/TemaDialog';
import { Dashboard } from '@/views/Dashboard';
import { Meetings } from '@/views/Meetings';
import { MeetingRoom } from '@/views/MeetingRoom';
import { Agenda } from '@/views/Agenda';
import { PresenceHistory } from '@/views/PresenceHistory';
import { Mensalidade } from '@/views/Mensalidade';
import { Contas } from '@/views/Contas';
import { Estoque } from '@/views/Estoque';
import { Members } from '@/views/Members';
import { Diretrizes } from '@/views/Diretrizes';
import { Login } from '@/views/Login';
import { FirstAccess } from '@/views/FirstAccess';
import { UsersAdmin } from '@/views/UsersAdmin';
import { Fiado } from '@/views/Fiado';
import { LogsAdmin } from '@/views/LogsAdmin';
import { RemindersAdmin } from '@/views/RemindersAdmin';
import { Install } from '@/views/Install';
import { cn } from '@/lib/utils';
import { consumirSaida } from '@/lib/format';

type NavItem = { key: View; label: string; icon: typeof LayoutDashboard };
type Grupo = { key: string; label: string; icon: typeof LayoutDashboard; itens: NavItem[] };
type View = 'painel' | 'reunioes' | 'agenda' | 'presencas' | 'mensalidade' | 'fiado' | 'estoque' | 'contas' | 'membros' | 'diretrizes' | 'usuarios' | 'logs' | 'reminders' | 'instalar';
const VIEWS: View[] = ['painel', 'reunioes', 'agenda', 'presencas', 'mensalidade', 'fiado', 'estoque', 'contas', 'membros', 'diretrizes', 'usuarios', 'logs', 'reminders', 'instalar'];

// O celular pode descartar a aba ao abrir outro app (visualizador de PDF, WhatsApp). A tela fica na hash
// e o toque que sai do site fica marcado: ao voltar, a central avisa que recarregou em vez de "sumir".
function viewInicial(): View {
  const destino = decodeURIComponent(window.location.hash.replace(/^#\/?/, ''));
  return VIEWS.includes(destino as View) ? (destino as View) : 'painel';
}

// Uma tela que quebra não pode levar o app inteiro embora: em celular isso parece a tela "abrindo e fechando".
class TelaSegura extends Component<{ children: ReactNode }, { erro: boolean }> {
  state = { erro: false };
  static getDerivedStateFromError() { return { erro: true }; }
  render() {
    if (!this.state.erro) return this.props.children;
    return (
      <div className="panel flex flex-wrap items-center gap-3 border-amber/40 bg-amber/10 p-5">
        <AlertTriangle className="size-5 shrink-0 text-amber" />
        <div className="min-w-0 flex-1 text-sm text-bone">Esta tela falhou no seu aparelho. O resto da central continua funcionando.</div>
        <Button size="sm" variant="outline" onClick={() => window.location.reload()}><RefreshCw className="size-4" /> Recarregar</Button>
      </div>
    );
  }
}

function Brand({ size = 40 }: { size?: number }) {
  return (
    <div className="flex items-center gap-2.5">
      <img src="/emblem.webp" alt="" width={size} height={size} className="shrink-0" style={{ width: size, height: size }} />
      <div className="leading-none">
        <div className="font-display text-lg tracking-wide text-bone">CARNICEIROS</div>
        <div className="text-[10px] font-bold uppercase tracking-[0.25em] text-blood-bright">Moto Clube</div>
      </div>
    </div>
  );
}

function Gate({ title, hint, action }: { title: string; hint: string; action?: ReactNode }) {
  return (
    <div className="grid min-h-dvh place-items-center px-6">
      <div className="panel ember-border w-full max-w-md p-8 text-center">
        <img src="/emblem.webp" alt="Emblema Carniceiros MC" className="mx-auto size-24 drop-shadow-[0_8px_24px_rgba(216,54,42,0.35)]" />
        <h1 className="mt-4 font-display text-3xl text-bone">{title}</h1>
        <p className="mt-2 text-sm text-muted-foreground">{hint}</p>
        {action && <div className="mt-5 flex justify-center">{action}</div>}
      </div>
    </div>
  );
}

function Shell() {
  const { authState, me, canEdit, canAgenda, canContas, canFlyer, canMensalidade, invite, logout, local, loading, error, reload, members, meetings, events, seed, appUpdate, appUpdatePhase, applyAppUpdate } = useClub();
  const [view, setView] = useState<View>(viewInicial);
  const [meetingId, setMeetingId] = useState<string | null>(null);
  const [seeding, setSeeding] = useState(false);
  const [profile, setProfile] = useState(false);
  const [tema, setTema] = useState(false);
  const [recarregou, setRecarregou] = useState(consumirSaida);

  // A tela fica na URL: um recarregamento do celular volta para o mesmo lugar, não para o Painel.
  useEffect(() => {
    const destino = `#/${view}`;
    if (window.location.hash !== destino) window.history.replaceState(null, '', destino);
  }, [view]);

  if (authState === 'loading') return <div className="grid min-h-dvh place-items-center"><div className="text-center"><img src="/emblem.webp" alt="" className="ember mx-auto size-20" /><div className="mt-4 flex items-center justify-center gap-2 text-sm text-muted-foreground"><Spinner className="text-amber" /> Abrindo a central do clube…</div></div></div>;
  if (authState === 'guest') return invite ? <FirstAccess /> : <Login />;
  if (authState === 'error') return <Gate title="Não foi possível carregar" hint={error ?? 'Erro inesperado.'} action={<Button onClick={() => void reload()}><RefreshCw className="size-4" /> Recarregar</Button>} />;

  const go = (v: View) => { setView(v); setMeetingId(null); };
  const openMeeting = (id: string) => { setMeetingId(id); setView('reunioes'); };
  const empty = !loading && members.length === 0 && meetings.length === 0 && events.length === 0;
  // Quatro grupos no lugar da fila de itens: no celular a barra de baixo mostra os grupos e as sub-abas
  // aparecem no topo da tela; no computador a sidebar mostra cada grupo com suas entradas.
  const grupos: Grupo[] = [
    { key: 'painel', label: 'Painel', icon: LayoutDashboard, itens: [{ key: 'painel', label: 'Meu painel', icon: LayoutDashboard }] },
    {
      key: 'agenda', label: 'Agenda', icon: CalendarDays, itens: [
        { key: 'agenda', label: 'Agenda', icon: CalendarDays },
        { key: 'reunioes', label: 'Reuniões', icon: Gavel },
        { key: 'presencas', label: 'Presenças', icon: ClipboardCheck },
      ],
    },
    {
      key: 'clube', label: 'Clube', icon: ShieldCheck, itens: [
        { key: 'membros', label: 'Membros', icon: Users },
        { key: 'diretrizes', label: 'Diretrizes', icon: BookOpen },
        ...(canEdit ? ([
          { key: 'usuarios', label: 'Usuários', icon: UserCog },
          { key: 'logs', label: 'Logs', icon: ScrollText },
          { key: 'reminders', label: 'Lembretes', icon: BellRing },
        ] as NavItem[]) : []),
      ],
    },
    {
      key: 'administrativo', label: 'Administrativo', icon: Briefcase, itens: [
        ...(canContas ? ([{ key: 'contas', label: 'Contas', icon: Receipt }] as NavItem[]) : []),
        { key: 'estoque', label: 'Estoque', icon: Package },
        { key: 'mensalidade', label: 'Mensalidade', icon: Wallet },
        { key: 'fiado', label: 'Fiado', icon: Wine },
      ],
    },
  ];
  const grupoAtivo = grupos.find(g => g.itens.some(i => i.key === view)) ?? null;

  const content = meetingId
    ? <MeetingRoom id={meetingId} onBack={() => setMeetingId(null)} />
    : view === 'reunioes' ? <Meetings onOpen={openMeeting} />
    : view === 'agenda' ? <Agenda onOpenMeeting={openMeeting} onOpenHistory={() => go('presencas')} />
    : view === 'presencas' ? <PresenceHistory onBack={() => go('agenda')} />
    : view === 'mensalidade' ? <Mensalidade />
    : view === 'fiado' ? <Fiado />
    : view === 'estoque' ? <Estoque />
    : view === 'contas' && canContas ? <Contas />
    : view === 'membros' ? <Members />
    : view === 'diretrizes' ? <Diretrizes />
    : view === 'usuarios' && canEdit ? <UsersAdmin />
    : view === 'logs' && canEdit ? <LogsAdmin />
    : view === 'reminders' && canEdit ? <RemindersAdmin />
    : view === 'instalar' ? <Install />
    : <Dashboard onOpenMeeting={openMeeting} onNavigate={go} />;

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[264px_1fr]">
      {/* Sidebar desktop */}
      <aside className="sticky top-0 hidden h-screen flex-col border-r border-sidebar-border bg-sidebar/80 px-4 py-5 backdrop-blur lg:flex">
        <Brand />
        <nav className="mt-7 grid gap-4">
          {grupos.map(grupo => (
            <div key={grupo.key}>
              <div className="flex items-center gap-2 px-3 pb-1.5 text-[10px] font-bold uppercase tracking-[0.2em] text-muted-foreground/70">
                <grupo.icon className="size-3.5" /> {grupo.label}
              </div>
              <div className="grid gap-0.5">
                {grupo.itens.map(item => {
                  const Icon = item.icon; const active = view === item.key && !meetingId;
                  return (
                    <button key={item.key} onClick={() => go(item.key)}
                      className={cn('flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-semibold transition-colors',
                        active ? 'bg-blood/15 text-blood-bright' : 'text-muted-foreground hover:bg-accent hover:text-bone')}>
                      <Icon className="size-4" /> {item.label}
                      {active && <span className="ml-auto size-1.5 rounded-full bg-blood" />}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>
        <div className="mt-auto grid gap-2 border-t border-sidebar-border pt-4 text-xs text-muted-foreground">
          {local && <span className="inline-flex items-center gap-1.5 rounded-md border border-amber/30 bg-amber/10 px-2 py-1 text-amber"><Database className="size-3" /> Modo local · fixtures</span>}
          <div className="flex items-center gap-2">
            <button onClick={() => setProfile(true)} title="Editar meu perfil"
              className="flex min-w-0 flex-1 items-center gap-2 rounded-md px-1 py-1 text-left transition-colors hover:bg-accent">
              <UserAvatar name={me?.name ?? '—'} size={28} photo={photoSrc('/api/me/photo', me?.photo_version)} />
              <span className="min-w-0 flex-1 truncate text-bone">{me?.name ?? '—'}</span>
              <UserRound className="size-3.5 shrink-0 text-muted-foreground" />
            </button>
            <button onClick={() => void logout()} aria-label="Sair" title="Sair" className="grid size-7 shrink-0 place-items-center rounded-md border border-border text-muted-foreground transition-colors hover:border-blood/50 hover:text-blood-bright"><LogOut className="size-3.5" /></button>
            <button onClick={() => setTema(true)} aria-label="Tema da central" title="Tema da central" className="grid size-7 shrink-0 place-items-center rounded-md border border-border text-muted-foreground transition-colors hover:border-amber/50 hover:text-amber"><Palette className="size-3.5" /></button>
          </div>
          <span className={cn('text-[11px] font-semibold uppercase tracking-wide', canEdit ? 'text-blood-bright' : canContas ? 'text-steel' : canAgenda ? 'text-amber' : canMensalidade ? 'text-acid' : 'text-muted-foreground')}>{canEdit ? 'Administrador' : canContas ? 'Diretoria · contas' : canAgenda ? 'Editor de agenda' : canMensalidade ? 'Edita mensalidade' : canFlyer ? 'Pode ler panfletos' : 'Somente leitura'}</span>
          <button onClick={() => void reload()} className="inline-flex items-center gap-1.5 text-left transition-colors hover:text-amber"><RefreshCw className="size-3" /> Recarregar dados</button>
          <button onClick={() => go('instalar')} className="inline-flex items-center gap-1.5 text-left transition-colors hover:text-amber"><Smartphone className="size-3" /> Instalar no celular</button>
        </div>
      </aside>

      {/* Top bar mobile */}
      <header className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-border bg-background/85 px-4 py-3 backdrop-blur lg:hidden">
        <Brand size={34} />
        <div className="flex items-center gap-2">
          <button onClick={() => setTema(true)} aria-label="Tema da central" title="Tema da central" className="grid size-9 place-items-center rounded-lg border border-border text-muted-foreground"><Palette className="size-4" /></button>
          <button onClick={() => setProfile(true)} aria-label="Meu perfil" title="Editar meu perfil" className="grid size-9 place-items-center rounded-lg border border-border text-muted-foreground"><UserAvatar name={me?.name ?? '—'} size={22} photo={photoSrc('/api/me/photo', me?.photo_version)} /></button>
          <button onClick={() => void reload()} aria-label="Recarregar" className="grid size-9 place-items-center rounded-lg border border-border text-muted-foreground"><RefreshCw className="size-4" /></button>
          <button onClick={() => void logout()} aria-label="Sair" className="grid size-9 place-items-center rounded-lg border border-border text-muted-foreground"><LogOut className="size-4" /></button>
        </div>
      </header>

      {/* pb-32: além do menu fixo, sobra a faixa onde o selo da plataforma fica depois de empurrado para cima. */}
      <main className="min-w-0 px-4 pt-5 pb-32 sm:px-6 lg:px-8 lg:pb-10">
        <div className="mx-auto max-w-6xl">
          {appUpdate && appUpdatePhase === 'ready' && (
            <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber/40 bg-amber/10 px-4 py-3">
              <div className="min-w-0 flex-1 text-sm text-bone">
                <strong className="font-display text-base">Central atualizada.</strong> A nova versão já baixou no celular. Reinicie o app para usar{' '}
                {appUpdate.notes ? <span className="text-muted-foreground">— {appUpdate.notes}</span> : null}
              </div>
              <Button size="sm" variant="outline" onClick={() => void applyAppUpdate()}><Download className="size-4" /> Reiniciar para aplicar</Button>
            </div>
          )}
          {recarregou && (
            <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-steel/40 bg-steel/10 px-4 py-3">
              <div className="min-w-0 flex-1 text-sm text-bone">O celular recarregou a página depois que você abriu um arquivo fora do app. Nada se perdeu: as contas ficam salvas no clube.</div>
              <Button size="sm" variant="ghost" onClick={() => setRecarregou(false)}>Entendi</Button>
            </div>
          )}
          {empty && canEdit && (
            <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber/40 bg-amber/10 px-4 py-3">
              <div className="text-sm text-bone"><strong className="font-display text-base">Bem-vindo à central.</strong> Comece cadastrando ou carregue dados de exemplo para explorar.</div>
              <Button size="sm" variant="outline" disabled={seeding} onClick={async () => { setSeeding(true); await seed(); setSeeding(false); }}>{seeding ? <Spinner /> : <Database className="size-4" />} Carregar exemplos</Button>
            </div>
          )}
          {grupoAtivo && grupoAtivo.itens.length > 1 && (
            <div className="panel mb-4 px-3 py-3 lg:hidden">
              <div className="mb-2.5 flex items-center gap-2 px-1 text-[11px] font-bold uppercase tracking-[0.2em] text-amber">
                <grupoAtivo.icon className="size-4" /> {grupoAtivo.label}
              </div>
              {/* As abas quebram em vez de rolar escondido: em 360px tudo precisa aparecer de uma vez. */}
              <div className="flex flex-wrap gap-2">
                {grupoAtivo.itens.map(item => {
                  const Icon = item.icon; const active = view === item.key && !meetingId;
                  return (
                    <button key={item.key} onClick={() => go(item.key)} aria-current={view === item.key ? 'page' : undefined}
                      className={cn('flex items-center gap-2 rounded-lg border px-3.5 py-2 text-[13px] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
                        active ? 'border-primary bg-primary text-primary-foreground shadow-[0_10px_24px_-12px_rgb(var(--pulse)/0.9)]' : 'border-border bg-background text-bone hover:border-amber/60 hover:text-amber')}>
                      <Icon className="size-4" /> {item.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          <TelaSegura key={meetingId ?? view}>{content}</TelaSegura>
        </div>
      </main>

      {/* Bottom nav mobile: os quatro grupos. As sub-abas do grupo aberto aparecem no topo da tela. */}
      <nav className="fixed inset-x-0 bottom-0 z-30 flex border-t border-border bg-background/95 backdrop-blur lg:hidden"
        style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}>
        {grupos.map(grupo => {
          const Icon = grupo.icon; const active = !meetingId && grupoAtivo?.key === grupo.key;
          return (
            <button key={grupo.key} onClick={() => go(grupo.itens[0].key)} aria-current={active ? 'page' : undefined}
              className={cn('flex min-w-0 flex-1 flex-col items-center gap-1 py-2.5 text-[11px] font-semibold transition-colors', active ? 'text-blood-bright' : 'text-muted-foreground')}>
              <Icon className="size-5" /> <span className="max-w-full truncate px-0.5">{grupo.label}</span>
              <span className={cn('h-0.5 w-6 rounded-full', active ? 'bg-blood' : 'bg-transparent')} />
            </button>
          );
        })}
      </nav>

      <ProfileDialog open={profile} onOpenChange={setProfile} onInstalar={() => { setProfile(false); go('instalar'); }} />
      <TemaDialog open={tema} onOpenChange={setTema} />
    </div>
  );
}

export default function App() {
  return (
    <ClubProvider>
      <Shell />
      <Toaster position="top-right" theme="dark" richColors closeButton />
    </ClubProvider>
  );
}