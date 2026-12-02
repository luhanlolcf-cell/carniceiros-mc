import { RequestError } from '@/api';
import type { PageViewport, PDFPageProxy } from 'pdfjs-dist';

// A nota chega digitalizada no celular (PDF) e a visão da nuvem só recebe imagem: a primeira página é
// renderizada aqui e sobe como pré-visualização. O PDF anexado continua sendo o documento guardado.
const LIMITE_BYTES = 650_000;
const LADO_MAXIMO = 1500;
const PRAZO_DESENHO = 20_000;

let carregado: Promise<typeof import('pdfjs-dist')> | null = null;

async function pdfjs() {
  if (!carregado) {
    carregado = (async () => {
      const mod = await import('pdfjs-dist');
      const worker = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
      mod.GlobalWorkerOptions.workerSrc = worker;
      return mod;
    })().catch(error => { carregado = null; throw error; });
  }
  return carregado;
}

function paraJpeg(canvas: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.82));
}

// O render agenda cada operação em requestAnimationFrame, que o aparelho congela quando a aba vai para
// segundo plano (o visualizador de PDF rouba a tela): pelo onContinue o pdf.js continua por microtarefa,
// que roda mesmo com a página oculta. O prazo transforma uma nota travada em aviso, não em espera eterna.
function desenharPagina(pagina: PDFPageProxy, viewport: PageViewport, canvas: HTMLCanvasElement): Promise<void> {
  const tarefa = pagina.render({ canvas, viewport });
  tarefa.onContinue = (continuar: () => void) => { void Promise.resolve().then(continuar); };
  return new Promise((resolve, reject) => {
    const cronometro = setTimeout(() => { tarefa.cancel(); reject(new RequestError('receipt_preview_failed')); }, PRAZO_DESENHO);
    tarefa.promise.then(
      () => { clearTimeout(cronometro); resolve(); },
      error => {
        clearTimeout(cronometro);
        reject(error instanceof RequestError ? error : new RequestError('receipt_preview_failed'));
      },
    );
  });
}

export async function pdfParaFoto(anexo: Blob): Promise<Blob> {
  const mod = await pdfjs();
  const tarefa = mod.getDocument({ data: new Uint8Array(await anexo.arrayBuffer()) });
  try {
    const doc = await tarefa.promise;
    const pagina = await doc.getPage(1);
    const base = pagina.getViewport({ scale: 1 });
    let escala = Math.min(1, LADO_MAXIMO / Math.max(base.width, base.height));
    for (let tentativa = 0; tentativa < 3; tentativa++) {
      const viewport = pagina.getViewport({ scale: escala });
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(viewport.width));
      canvas.height = Math.max(1, Math.round(viewport.height));
      const ctx = canvas.getContext('2d');
      if (!ctx) break;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await desenharPagina(pagina, viewport, canvas);
      const foto = await paraJpeg(canvas);
      if (foto && foto.size <= LIMITE_BYTES) return foto;
      escala *= 0.75;
    }
    throw new RequestError('receipt_preview_failed');
  } catch (error) {
    if (error instanceof RequestError) throw error;
    throw new RequestError('receipt_preview_failed');
  } finally {
    await tarefa.destroy();
  }
}
