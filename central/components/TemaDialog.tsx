import { useEffect, useState } from 'react';
import { Check, Palette } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export type Tema = { key: string; nome: string; nota: string; cores: [string, string, string, string] };

export const TEMAS: Tema[] = [
  { key: 'motoclube', nome: 'Motoclube', nota: 'Asfalto, couro e âmbar — o visual clássico do clube.', cores: ['#14100b', '#221913', '#e0a458', '#d8362a'] },
  { key: 'papel', nome: 'Papel de clube', nota: 'Fundo claro de ata oficial, tinta escura e serifa de documento.', cores: ['#f2ecdf', '#fbf7ee', '#96660f', '#9c2b1c'] },
  { key: 'noite', nome: 'Noite de cromo', nota: 'Azul-marinho com ciano de farol e cantos arredondados.', cores: ['#0a1120', '#101a2e', '#6ea8fe', '#38bdf8'] },
  { key: 'aco', nome: 'Aço escovado', nota: 'Grafite industrial, laranja de sinalização e cantos retos.', cores: ['#15171a', '#1e2227', '#ffb020', '#ff7a1a'] },
];

export function aplicarTema(key: string) {
  document.documentElement.dataset.tema = key;
  localStorage.setItem('app.tema', key);
}

export function TemaDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const [ativo, setAtivo] = useState(() => document.documentElement.dataset.tema || 'motoclube');

  useEffect(() => {
    if (open) setAtivo(document.documentElement.dataset.tema || 'motoclube');
  }, [open]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 font-display text-2xl"><Palette className="size-5 text-amber" /> Tema da central</DialogTitle>
          <DialogDescription>Escolha a aparência do app. A escolha vale para este aparelho e você pode trocar quando quiser.</DialogDescription>
        </DialogHeader>

        <div className="grid gap-2">
          {TEMAS.map(tema => (
            <button key={tema.key} type="button" onClick={() => { aplicarTema(tema.key); setAtivo(tema.key); }}
              aria-pressed={ativo === tema.key}
              className={cn('flex items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition-colors',
                ativo === tema.key ? 'border-amber/60 bg-amber/10' : 'border-border hover:border-amber/40')}>
              <span className="flex shrink-0 items-center -space-x-1.5">
                {tema.cores.map(cor => (
                  <span key={cor} className="size-5 rounded-full border border-black/20" style={{ background: cor }} />
                ))}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-display text-base leading-tight text-bone">{tema.nome}</span>
                <span className="block text-xs text-muted-foreground">{tema.nota}</span>
              </span>
              {ativo === tema.key && <Check className="size-4 shrink-0 text-amber" />}
            </button>
          ))}
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Fechar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}