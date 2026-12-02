import { useCallback, useEffect, useRef, useState } from 'react';
import { Upload, Sparkles, Image as ImageIcon, Check, RefreshCw, Pencil, TriangleAlert } from 'lucide-react';
import { RequestError, compressImage, message, requestBackend, signedPath, uploadToSigned } from '@/api';
import type { Extraction } from '@/types';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Spinner } from '@/components/common';
import { cn } from '@/lib/utils';

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
type Phase = 'pick' | 'working' | 'error';

const STEPS = ['Enviar imagem', 'Confirmar arquivo', 'IA lendo o panfleto', 'Dados extraídos'];

export function FlyerDialog({ open, onOpenChange, onExtracted, onManual, allowManual = true }: {
  open: boolean; onOpenChange: (v: boolean) => void;
  onExtracted: (extraction: Extraction, flyerId: string) => void; onManual: () => void; allowManual?: boolean;
}) {
  const local = import.meta.env.DEV;
  const [phase, setPhase] = useState<Phase>('pick');
  const [blob, setBlob] = useState<Blob | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [fileName, setFileName] = useState('');
  const [step, setStep] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [compressing, setCompressing] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const runId = useRef(0);

  useEffect(() => {
    if (open) { setPhase('pick'); setStep(0); setError(null); }
    else { runId.current++; if (preview) URL.revokeObjectURL(preview); setPreview(null); setBlob(null); setFileName(''); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const pick = useCallback(async (file: File) => {
    if (!file.type.startsWith('image/')) { setError('Escolha um arquivo de imagem (JPG, PNG ou WebP).'); setPhase('error'); return; }
    setCompressing(true); setError(null);
    try {
      const compressed = await compressImage(file);
      if (preview) URL.revokeObjectURL(preview);
      setBlob(compressed); setPreview(URL.createObjectURL(compressed)); setFileName(file.name); setPhase('pick');
    } catch (e) { setError(message(e)); setPhase('error'); }
    finally { setCompressing(false); }
  }, [preview]);

  const run = useCallback(async () => {
    if (!blob) return;
    const guard = ++runId.current;
    setPhase('working'); setError(null); setStep(0);
    try {
      const intent = await requestBackend('/api/flyers', { method: 'POST' });
      const id = intent.id as string;
      await uploadToSigned(signedPath(intent), blob);
      if (guard !== runId.current) return;
      setStep(1);
      await requestBackend(`/api/flyers/${id}/complete`, { method: 'POST' });
      if (guard !== runId.current) return;
      setStep(2);
      const deadline = Date.now() + 120_000;
      let result: any = null;
      while (Date.now() < deadline) {
        result = await requestBackend(`/api/flyers/${id}/parse`, { method: 'POST', signal: AbortSignal.timeout(60_000) });
        if (guard !== runId.current) return;
        if (result.status === 'parsed') break;
        if (result.status === 'failed') throw new RequestError(result.error || 'ai_service_unavailable');
        await sleep(1500);
      }
      if (!result || result.status !== 'parsed') throw new RequestError('ai_service_unavailable', 0, true);
      setStep(3);
      await sleep(450);
      if (guard !== runId.current) return;
      onExtracted(result.extraction as Extraction, id);
      onOpenChange(false);
    } catch (e) {
      if (guard !== runId.current) return;
      setError(message(e)); setPhase('error');
    }
  }, [blob, onExtracted, onOpenChange]);

  const working = phase === 'working';

  return (
    <Dialog open={open} onOpenChange={v => { if (!working) onOpenChange(v); }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 font-display text-2xl"><Sparkles className="size-5 text-amber" /> Ler panfleto com IA</DialogTitle>
          <DialogDescription>Envie o panfleto da festa. A IA identifica nome, local e data e preenche a agenda para você revisar.</DialogDescription>
        </DialogHeader>

        <input ref={inputRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden"
          onChange={e => { const f = e.target.files?.[0]; if (f) void pick(f); e.target.value = ''; }} />

        {phase !== 'working' && (
          <button type="button" disabled={compressing}
            onClick={() => inputRef.current?.click()}
            onDragOver={e => { e.preventDefault(); setDragging(true); }}
            onDragLeave={() => setDragging(false)}
            onDrop={e => { e.preventDefault(); setDragging(false); const f = e.dataTransfer.files?.[0]; if (f) void pick(f); }}
            className={cn('relative grid w-full place-items-center gap-2 overflow-hidden rounded-xl border-2 border-dashed px-4 py-7 text-center transition-colors',
              dragging ? 'border-amber bg-amber/10' : 'border-border bg-muted/20 hover:border-amber/60 hover:bg-muted/40')}>
            {preview
              ? <img src={preview} alt="Pré-visualização do panfleto" className="max-h-44 rounded-lg object-contain shadow-lg" />
              : <span className="grid size-12 place-items-center rounded-xl bg-amber/15 text-amber">{compressing ? <Spinner className="size-5" /> : <Upload className="size-6" />}</span>}
            <span className="text-sm font-medium text-bone">{compressing ? 'Preparando imagem…' : preview ? fileName : 'Arraste o panfleto ou clique para escolher'}</span>
            <span className="text-xs text-muted-foreground">{preview && blob ? `${(blob.size / 1024).toFixed(0)} KB · otimizado para a IA` : 'JPG, PNG ou WebP · a imagem é otimizada automaticamente'}</span>
          </button>
        )}

        {phase === 'working' && (
          <div className="grid gap-4">
            {preview && <img src={preview} alt="Panfleto em leitura" className="mx-auto max-h-40 rounded-lg object-contain opacity-90 shadow-lg" />}
            <ol className="grid gap-2.5">
              {STEPS.map((label, i) => {
                const done = i < step, active = i === step;
                return (
                  <li key={label} className="flex items-center gap-3 text-sm">
                    <span className={cn('grid size-6 place-items-center rounded-full border text-xs',
                      done ? 'border-acid bg-acid/15 text-acid' : active ? 'border-amber bg-amber/15 text-amber' : 'border-border text-muted-foreground')}>
                      {done ? <Check className="size-3.5" /> : active ? <Spinner className="size-3.5" /> : i + 1}
                    </span>
                    <span className={cn(done ? 'text-muted-foreground line-through' : active ? 'font-medium text-bone' : 'text-muted-foreground')}>{label}</span>
                  </li>
                );
              })}
            </ol>
            {local && <p className="text-center text-xs text-amber/80">Modo local: a extração é um exemplo simulado.</p>}
          </div>
        )}

        {phase === 'error' && error && (
          <div className="flex items-start gap-3 rounded-lg border border-danger/40 bg-danger/10 px-3 py-2.5 text-sm text-bone">
            <TriangleAlert className="mt-0.5 size-4 shrink-0 text-danger" />
            <span>{error}</span>
          </div>
        )}

        <DialogFooter>
          {phase === 'error' ? (
            <>
              {allowManual && <Button variant="outline" onClick={onManual}><Pencil className="size-4" /> Preencher manualmente</Button>}
              <Button variant="outline" onClick={() => { setPhase('pick'); setError(null); }}><RefreshCw className="size-4" /> Trocar imagem</Button>
              {blob && <Button onClick={() => void run()}><Sparkles className="size-4" /> Tentar de novo</Button>}
            </>
          ) : phase === 'working' ? (
            <Button disabled><Spinner /> Lendo o panfleto…</Button>
          ) : (
            <>
              {allowManual && <Button variant="outline" onClick={onManual}><Pencil className="size-4" /> Manual</Button>}
              <Button onClick={() => void run()} disabled={!blob || compressing}>
                {blob ? <Sparkles className="size-4" /> : <ImageIcon className="size-4" />} Ler com IA
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}