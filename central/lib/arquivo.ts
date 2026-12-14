import { baixarBlob } from '@/lib/mensalidadePdf';

// No celular o compartilhamento nativo entrega o arquivo ao WhatsApp/Arquivos; cancelado o diálogo, não se baixa nada.
export async function entregarArquivo(blob: Blob, nome: string, titulo: string) {
  const arquivo = new File([blob], nome, { type: blob.type });
  if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [arquivo] })) {
    try { await navigator.share({ files: [arquivo], title: titulo }); return; }
    catch (e) { if ((e as DOMException)?.name === 'AbortError') return; }
  }
  baixarBlob(blob, nome);
}