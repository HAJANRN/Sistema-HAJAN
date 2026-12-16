const REVOGAR_URL_MS = 1000;

export function baixarArquivo(blob: Blob, nome: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = nome;
  document.body.append(link);
  link.click();
  link.remove();
  // o navegador ainda lê o endereço depois do clique: revoga só um pouco depois
  window.setTimeout(() => URL.revokeObjectURL(url), REVOGAR_URL_MS);
}

/** Copia com a formatação; navegador sem suporte copia só o texto. */
export async function copiarRico(texto: string, html: string): Promise<void> {
  if (typeof ClipboardItem === 'undefined') return navigator.clipboard.writeText(texto);
  await navigator.clipboard.write([
    new ClipboardItem({
      'text/html': new Blob([html], { type: 'text/html' }),
      'text/plain': new Blob([texto], { type: 'text/plain' }),
    }),
  ]);
}
