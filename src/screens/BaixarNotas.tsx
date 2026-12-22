import { useState } from 'react';
import { Download } from 'lucide-react';
import { notasDoPedido, zipDasNotas } from '../cargas/baixarNotas';
import type { Order } from '../types';
import { usePdfsDrive } from './NotasDrive';

const baixarPdf = async (url: string) => {
  const resposta = await fetch(url);
  return resposta.ok ? new Uint8Array(await resposta.arrayBuffer()) : null;
};

/** Baixa num só .zip os DANFEs de todas as notas do pedido. */
export function BaixarNotas({ order }: { order: Order }) {
  const pdfs = usePdfsDrive();
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const notas = notasDoPedido(order);
  if (!notas.length) return null;

  const baixar = async () => {
    setOcupado(true);
    setAviso(null);
    const { zip, faltando } = await zipDasNotas(notas, pdfs, baixarPdf);
    if (zip) {
      const url = URL.createObjectURL(new Blob([zip as BlobPart], { type: 'application/zip' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = `Notas ${order.type} ${order.number} ${order.route}.zip`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    }
    if (faltando.length) setAviso(`Sem PDF: NF ${faltando.join(', ')}`);
    setOcupado(false);
  };

  return (
    <div className="order-notas">
      <button type="button" onClick={baixar} disabled={ocupado}>
        <Download size={15} aria-hidden="true" />
        {ocupado ? 'Baixando…' : `Baixar ${notas.length === 1 ? 'nota' : `${notas.length} notas`}`}
      </button>
      {aviso && <small role="status">{aviso}</small>}
    </div>
  );
}
