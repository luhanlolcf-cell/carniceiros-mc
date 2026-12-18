import { useEffect, useState, type ReactNode } from 'react';
import { Apple, ArrowLeft, Check, Copy, Download, Info, Smartphone } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { requestBackend } from '@/api';
import { Pill } from '@/components/common';
import { isNativeApp, isStandalone, platform, siteOrigin } from '@/lib/device';

function Step({ n, children }: { n: number; children: ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className="grid size-6 shrink-0 place-items-center rounded-full border border-amber/40 bg-amber/10 font-display text-xs text-amber">{n}</span>
      <span className="min-w-0 flex-1 text-sm leading-relaxed text-bone">{children}</span>
    </li>
  );
}

function Card({ title, icon, hue, featured, right, children }: { title: string; icon: ReactNode; hue: string; featured?: boolean; right?: ReactNode; children: ReactNode }) {
  return (
    <section className="panel p-5" style={featured ? { borderColor: `color-mix(in srgb, ${hue} 55%, transparent)` } : undefined}>
      <div className="mb-1 flex flex-wrap items-center gap-2">
        {icon}
        <h2 className="font-display text-xl text-bone">{title}</h2>
        {featured && <span className="rounded-full border border-amber/40 bg-amber/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-amber">seu aparelho</span>}
        {right && <div className="ml-auto">{right}</div>}
      </div>
      {children}
    </section>
  );
}

function Aviso({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <div>
      <div className="text-[11px] font-bold uppercase tracking-wider text-blood-bright">{titulo}</div>
      <div className="mt-1 text-xs leading-relaxed text-muted-foreground">{children}</div>
    </div>
  );
}

// Versão em texto do passo a passo: o administrador copia e manda no grupo, onde o link abre no navegador do WhatsApp.
function passoPassoIos(url: string) {
  return [
    'CENTRAL DO CARNICEIROS MC — INSTALAR NO IPHONE',
    '',
    `1. Abra o SAFARI e entre em ${url}`,
    '   Recebeu o link no WhatsApp? toque no link e depois em Abrir no Safari.',
    '2. Espere aparecer a tela de login da central.',
    '3. Toque em Compartilhar (o quadrado com a seta para cima).',
    '4. Role para baixo e toque em “Adicionar à Tela de Início”.',
    '5. Deixe o nome “Carniceiros MC” e toque em Adicionar.',
    '6. Abra o ícone que surgiu na Tela de Início e faça o login do clube.',
    '',
    'Abre em tela cheia, sem as barras do Safari, e sempre na versão mais nova do clube (não tem atualização de loja).',
    'Só funciona no Safari: no Chrome ou no Firefox do iPhone esse menu não aparece.',
  ].join('\n');
}

export function Install({ onBack }: { onBack?: () => void }) {
  const [copiado, setCopiado] = useState(false);
  const [guiaCopiado, setGuiaCopiado] = useState(false);
  const [linkCopiado, setLinkCopiado] = useState(false);
  const [estado, setEstado] = useState({ instalador: false, nativo: false, disp: 'desktop' as ReturnType<typeof platform> });
  const [apk, setApk] = useState<{ version_name: string | null; size_bytes: number; url: string } | null>(null);
  const [buscando, setBuscando] = useState(true);

  // matchMedia e navigator.standalone só fazem sentido no navegador, depois da montagem.
  useEffect(() => {
    setEstado({ instalador: isStandalone(), nativo: isNativeApp(), disp: platform() });
    // A versão do instalador vem do site (que pergunta ao repositório): assim publicar uma release nova não exige recompilar.
    let vivo = true;
    requestBackend('/api/app/apk')
      .then(r => { if (vivo) setApk(typeof r?.url === 'string' && r.url.startsWith('https://') ? r : null); })
      .catch(() => { if (vivo) setApk(null); })
      .finally(() => { if (vivo) setBuscando(false); });
    return () => { vivo = false; };
  }, []);

  const url = siteOrigin();
  const tamanhoMb = apk?.size_bytes ? `${(apk.size_bytes / 1_048_576).toFixed(1).replace('.', ',')} MB` : '';
  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiado(true);
      toast.success('Endereço da central copiado.');
    } catch {
      toast.error('Seu navegador bloqueou a cópia automática: selecione o endereço acima e copie.');
    }
  };

  const copiarGuia = async () => {
    try {
      await navigator.clipboard.writeText(passoPassoIos(url));
      setGuiaCopiado(true);
      toast.success('Passo a passo copiado: cole no grupo.');
    } catch {
      toast.error('Seu navegador bloqueou a cópia automática: siga os passos na tela.');
    }
  };

  const copiarLinkApk = async () => {
    if (!apk?.url) return;
    try {
      await navigator.clipboard.writeText(apk.url);
      setLinkCopiado(true);
      toast.success('Link do app copiado: cole no grupo.');
    } catch {
      toast.error('Seu navegador bloqueou a cópia automática: toque em Baixar o app.');
    }
  };

  return (
    <div className="animate-fade-up grid gap-5">
      {onBack && (
        <Button variant="ghost" size="sm" className="w-fit" onClick={onBack}><ArrowLeft className="size-4" /> Voltar para o acesso</Button>
      )}

      <section className="panel ember-border relative overflow-hidden p-6">
        <div className="pointer-events-none absolute -top-16 -right-10 size-56 rounded-full bg-amber/15 blur-3xl" />
        <div className="relative">
          <h1 className="font-display text-3xl text-bone sm:text-4xl">Instalar a central como app</h1>
          <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
            Não precisa de loja, de conta da Apple nem de taxa: o atalho na tela inicial abre a central em tela cheia,
            sem as barras do navegador, e mantém o seu login. O clube atualiza o site e todos já abrem a versão nova.
          </p>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            {estado.instalador
              ? <Pill hue="var(--acid)">Esta página já está aberta como app</Pill>
              : <Pill hue="var(--amber)">Aberta no navegador — dá para instalar</Pill>}
            {estado.nativo && <Pill hue="var(--steel)">App do clube (Android) em execução</Pill>}
          </div>
        </div>
      </section>

      <Card
        title="iPhone e iPad (iOS)"
        icon={<Apple className="size-4 text-bone" />}
        hue="var(--bone)"
        featured={estado.disp === 'iphone'}
        right={<Button variant="outline" size="sm" onClick={() => void copiarGuia()}>{guiaCopiado ? <Check className="size-4 text-acid" /> : <Copy className="size-4" />} Copiar passo a passo</Button>}
      >
        <p className="mt-1 text-sm text-muted-foreground">São sete toques no Safari. Sem loja, sem conta da Apple, sem taxa — e o atalho sempre abre a versão mais nova da central.</p>
        <ol className="mt-4 grid gap-3 lg:grid-cols-2">
          <Step n={1}>Abra o <strong className="text-bone">Safari</strong> e vá para <strong className="text-bone">{url.replace(/^https?:\/\//, '')}</strong>. Só o Safari instala: no Chrome e no Firefox do iPhone esse menu não existe.</Step>
          <Step n={2}>Veio pelo WhatsApp? toque no link e depois em <strong className="text-bone">Abrir no Safari</strong> — o navegador de dentro do WhatsApp não mostra a opção de instalar.</Step>
          <Step n={3}>Espere a central carregar até aparecer a <strong className="text-bone">tela de login</strong>. O iOS desenha o ícone com a página que estiver aberta naquele momento.</Step>
          <Step n={4}>Toque em <strong className="text-bone">Compartilhar</strong> (o quadrado com seta para cima): na barra de baixo junto do endereço nos iOS mais novos, no canto inferior direito nos antigos e no canto superior direito no iPad.</Step>
          <Step n={5}>Role o menu até o fim e toque em <strong className="text-bone">Adicionar à Tela de Início</strong>.</Step>
          <Step n={6}>Confirme o nome <strong className="text-bone">Carniceiros MC</strong> (pode trocar) e toque em <strong className="text-bone">Adicionar</strong>.</Step>
          <Step n={7}>Abra pelo ícone — ele cai na última página da Tela de Início: arraste para onde quiser, ou procure por “Carniceiros”. Faça o login do clube, que é o mesmo do site e fica salvo.</Step>
        </ol>
        <div className="mt-4 grid gap-4 rounded-xl border border-border bg-muted/30 p-4 sm:grid-cols-2">
          <Aviso titulo="Não aparece “Adicionar à Tela de Início”">Você está no Chrome, no Firefox ou no navegador do WhatsApp/Instagram. Abra o link no Safari e volte ao passo 4.</Aviso>
          <Aviso titulo="O ícone saiu como foto da página">Apague o atalho, abra a central no Safari, espere carregar o login e repita os passos 4 a 6.</Aviso>
          <Aviso titulo="Preciso atualizar o app?">Não. O atalho abre o site do clube: quando a diretoria publica uma versão nova, o próximo toque já abre a nova.</Aviso>
          <Aviso titulo="Como remover">Segure o ícone → Remover App → Remover da Tela de Início. Os dados do clube ficam no site; para encerrar o seu login, use Sair dentro da central antes de apagar.</Aviso>
        </div>
      </Card>

      <Card title="Android" icon={<Smartphone className="size-4 text-amber" />} hue="var(--amber)" featured={estado.disp === 'android'}>
        <ol className="mt-3 grid gap-3 lg:grid-cols-2">
          <Step n={1}>Abra o endereço da central no <strong className="text-bone">Chrome</strong> (o app do clube já faz isso por você).</Step>
          <Step n={2}>Toque no <strong className="text-bone">⋮</strong> no canto superior direito.</Step>
          <Step n={3}>Toque em <strong className="text-bone">Instalar app</strong> — se aparecer só <strong className="text-bone">Adicionar à tela principal</strong>, use essa.</Step>
          <Step n={4}>Confirme em <strong className="text-bone">Adicionar</strong>. O ícone do clube aparece junto dos outros apps.</Step>
        </ol>
        <div className="mt-4 rounded-xl border border-border bg-muted/30 p-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-bone"><Download className="size-4 text-amber" /> App do clube (APK)</div>
          {apk ? (
            <>
              <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                Versão <strong className="text-bone">{apk.version_name ?? 'mais nova'}</strong>{tamanhoMb ? ` · ${tamanhoMb}` : ''} · só Android.
                O arquivo vem da publicação do clube: quando sai uma versão nova, este botão já aponta para ela.
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <Button asChild>
                  <a href={apk.url} target="_blank" rel="noreferrer"><Download className="size-4" /> Baixar o app</a>
                </Button>
                <Button variant="outline" size="sm" onClick={() => void copiarLinkApk()}>
                  {linkCopiado ? <Check className="size-4 text-acid" /> : <Copy className="size-4" />} Copiar link
                </Button>
              </div>
              <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">
                {estado.nativo
                  ? 'Você está dentro do app: o Android abre o navegador para baixar o arquivo. Não dá para instalar por dentro dele.'
                  : 'Depois de baixar, abra o arquivo e aceite instalar deste navegador. Instalar por cima não apaga o login nem os dados do clube.'}
              </p>
            </>
          ) : buscando ? (
            <p className="mt-1.5 text-xs text-muted-foreground">Procurando a versão mais nova do app…</p>
          ) : (
            <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
              A lista de versões não respondeu agora. Recarregue a página; se continuar, peça o arquivo
              <strong className="text-bone"> Carniceiros-MC.apk </strong> ao administrador.
            </p>
          )}
        </div>
      </Card>

      <section className="panel p-5">
        <h2 className="font-display text-xl text-bone">Endereço da central</h2>
        <p className="mt-1 text-sm text-muted-foreground">Cole no navegador ou envie para outro integrante.</p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <input readOnly value={url} onFocus={e => e.target.select()} className="min-w-0 flex-1 rounded-lg border border-border bg-muted/40 px-3 py-2 font-mono text-sm text-bone" />
          <Button variant="outline" onClick={() => void copiar()}>
            {copiado ? <Check className="size-4 text-acid" /> : <Copy className="size-4" />} Copiar
          </Button>
        </div>
      </section>

      <section className="flex flex-wrap items-start gap-3 rounded-xl border border-steel/40 bg-steel/10 p-4 text-sm text-bone">
        <Info className="mt-0.5 size-4 shrink-0 text-steel" />
        <div className="min-w-0 flex-1 leading-relaxed">
          Instalar não cria outra conta: é o mesmo login de sempre. Para remover, é só segurar o ícone na tela inicial e apagar o atalho —
          os dados do clube ficam no site, não no aparelho.
        </div>
      </section>
    </div>
  );
}
