import { useState } from 'react';
import { BookOpen, ChevronDown, ScrollText } from 'lucide-react';
import { useClub } from '@/store';
import { Pill } from '@/components/common';
import { cn } from '@/lib/utils';

// Diretrizes do motoclube: documentos de consulta para todos os integrantes.
// Estatuto e Código de Conduta oficiais ainda estão em desenvolvimento: enquanto isso a aba mostra
// um TEXTO DE EXEMPLO, marcado como tal, e o arquivo oficial entra em `arquivo` quando for publicado.
type Secao = { titulo: string; texto: string };
type Documento = { titulo: string; resumo: string; arquivo: string | null; secoes: Secao[] };

const DOCUMENTOS: Documento[] = [
  {
    titulo: 'Estatuto do clube',
    resumo: 'Diretrizes oficiais: direitos, deveres e representação do motoclube.',
    arquivo: null,
    secoes: [
      { titulo: 'I · Da denominação, sede e fins', texto: 'O presente estatuto disciplina o clube motoeiro, sem fins lucrativos, com sede no município de registro dos fundadores. São fins do clube: promover a camaradagem entre integrantes, organizar passeios e eventos e zelar pela boa imagem da estandarte.' },
      { titulo: 'II · Dos membros', texto: 'Categorias: efetivo, colaborador e honorário. A admissão depende de indicação de membro efetivo e aprovação da maioria da diretoria em reunião. Direitos: voz e voto nas assembleias, uso do emblema e participação nos passeios. Deveres: manter a mensalidade em dia, cumprir o código de conduta e representar o clube com respeito.' },
      { titulo: 'III · Das reuniões', texto: 'Reuniões ordinárias mensais com chamada de presença; assembleias gerais extraordinárias para votar matérias graves. A ata de cada reunião fica registrada na central do clube.' },
      { titulo: 'IV · Da diretoria', texto: 'A diretoria é composta por presidente, tesouraria e conselho. O mandato é de um ano, permitida uma reeleição. Lançamentos de contas, estoque e fiado são feitos apenas por quem tem permissão na central.' },
      { titulo: 'V · Das disposições finais', texto: 'Os casos omissos são decididos pela assembleia geral. Este texto é um exemplo em desenvolvimento e não substitui o estatuto oficial do clube.' },
    ],
  },
  {
    titulo: 'Código de conduta',
    resumo: 'Regras de convivência nos passeios, reuniões e eventos do clube.',
    arquivo: null,
    secoes: [
      { titulo: '1 · Respeito e convivência', texto: 'Tratar todos os integrantes com respeito, sem distinção de categoria. Insultos, discriminação e assédio geram advertência e, em reincidência, afastamento do clube.' },
      { titulo: '2 · Representação da estandarte', texto: 'Em público, o emblema e o vestuário do clube representam todos os integrantes. Quem bebe não pilota: o clube não endossa condutas de risco na estrada.' },
      { titulo: '3 · Passeios e comboio', texto: 'Respeitar a ordem do comboio, a distância entre motos e as paradas combinadas. Falta de comunicação com o líder do passeio é falta grave.' },
      { titulo: '4 · Reuniões, presença e fiado', texto: 'A presença é conferida pela chamada; ausência sem justificativa entra no histórico. O fiado do clube tem corte na reunião ordinária do mês e o acerto congela 30%.' },
      { titulo: '5 · Uso da central', texto: 'Cada integrante responde pelo próprio login. Dados de mensalidade, fiado e contas são visíveis conforme a permissão de cada área.' },
    ],
  },
];

export function Diretrizes() {
  const { canEdit } = useClub();
  const [aberto, setAberto] = useState<string | null>(null);

  return (
    <div className="animate-fade-up grid gap-5">
      <div className="grid gap-1.5">
        <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.25em] text-blood-bright">
          <span className="h-px w-5 bg-blood/60" aria-hidden /> Clube
        </div>
        <h1 className="font-display text-3xl text-bone">Diretrizes do clube</h1>
        <p className="text-sm text-muted-foreground">Documentos para consulta de todos os integrantes.</p>
      </div>

      <section className="panel flex flex-wrap items-center gap-3 border-amber/40 bg-amber/10 p-4">
        <ScrollText className="size-5 shrink-0 text-amber" />
        <p className="min-w-0 flex-1 text-sm text-bone">
          O estatuto e o código de conduta <strong>oficiais</strong> ainda estão em desenvolvimento. Até a publicação, a aba mostra
          <strong> texto de exemplo</strong> — quando a versão oficial sair, ela substitui este conteúdo.
        </p>
      </section>

      <section className="grid gap-3">
        {DOCUMENTOS.map(doc => {
          const expandido = aberto === doc.titulo;
          return (
            <section key={doc.titulo} className="panel overflow-hidden">
              <div className="flex flex-wrap items-center gap-3 p-4">
                <span className="grid size-10 shrink-0 place-items-center rounded-lg border border-tan/40 bg-muted/30">
                  <ScrollText className="size-5 text-amber" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-display text-lg leading-tight text-bone">{doc.titulo}</span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">{doc.resumo}</span>
                </span>
                <span className="flex shrink-0 flex-wrap items-center gap-2">
                  {doc.arquivo && (
                    <a href={doc.arquivo} target="_blank" rel="noreferrer"
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-amber/50 bg-amber/10 px-3 text-sm font-semibold text-amber transition-colors hover:bg-amber/20">
                      <BookOpen className="size-4" /> Abrir oficial
                    </a>
                  )}
                  <button onClick={() => setAberto(expandido ? null : doc.titulo)} aria-expanded={expandido}
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border px-3 text-sm font-semibold text-bone transition-colors hover:border-amber/40">
                    {expandido ? 'Fechar exemplo' : 'Ver exemplo'}
                    <ChevronDown className={cn('size-4 transition-transform', expandido && 'rotate-180')} />
                  </button>
                </span>
              </div>

              {expandido && (
                <div className="grid gap-4 border-t border-dashed border-tan/40 p-4">
                  <div className="flex justify-start">
                    <Pill hue="var(--amber)">Exemplo · não oficial</Pill>
                  </div>
                  {doc.secoes.map(secao => (
                    <div key={secao.titulo} className="grid gap-1">
                      <h2 className="font-display text-base text-bone">{secao.titulo}</h2>
                      <p className="text-sm leading-relaxed text-muted-foreground">{secao.texto}</p>
                    </div>
                  ))}
                </div>
              )}
            </section>
          );
        })}
      </section>

      {canEdit && (
        <p className="text-xs text-muted-foreground">
          Quando os documentos oficiais saírem, o arquivo entra no card e o botão "Abrir oficial" aparece para todos os integrantes.
        </p>
      )}
    </div>
  );
}