import { useEffect, useState, type CSSProperties } from 'react';
import { Check, Download, LoaderCircle, TriangleAlert } from 'lucide-react';
import { notasDoPedido, zipDasNotas } from '../cargas/baixarNotas';
import type { Order } from '../types';
import { usePdfsDrive } from './NotasDrive';

const baixarPdf = async (url: string) => {
  const resposta = await fetch(url);
  return resposta.ok ? new Uint8Array(await resposta.arrayBuffer()) : null;
};

const TEMPO_DO_PRONTO_MS = 2500;

type Estado = { fase: 'parado' } | { fase: 'baixando'; feitas: number } | { fase: 'pronto' };

/** Baixa num só .zip os DANFEs de todas as notas do pedido. */
export function BaixarNotas({ order }: { order: Order }) {
  const pdfs = usePdfsDrive();
  const [estado, setEstado] = useState<Estado>({ fase: 'parado' });
  const [faltando, setFaltando] = useState<string[]>([]);

  useEffect(() => {
    if (estado.fase !== 'pronto') return;
    const volta = setTimeout(() => setEstado({ fase: 'parado' }), TEMPO_DO_PRONTO_MS);
    return () => clearTimeout(volta);
  }, [estado.fase]);

  const notas = notasDoPedido(order);
  if (!notas.length) return null;

  const baixar = async () => {
    setFaltando([]);
    setEstado({ fase: 'baixando', feitas: 0 });
    const r = await zipDasNotas(notas, pdfs, baixarPdf, (feitas) => setEstado({ fase: 'baixando', feitas }));
    if (r.zip) {
      const url = URL.createObjectURL(new Blob([r.zip as BlobPart], { type: 'application/zip' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = `Notas ${order.type} ${order.number} ${order.route}.zip`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    }
    setFaltando(r.faltando);
    setEstado({ fase: r.zip ? 'pronto' : 'parado' });
  };

  const feitas = estado.fase === 'baixando' ? estado.feitas : 0;

  return (
    <div className="order-notas">
      <button
        type="button"
        className={estado.fase}
        style={{ '--andamento': `${(feitas / notas.length) * 100}%` } as CSSProperties}
        onClick={baixar}
        disabled={estado.fase === 'baixando'}
      >
        <span className="order-notas-icone" aria-hidden="true">
          {estado.fase === 'baixando' ? <LoaderCircle size={15} className="gira" /> : estado.fase === 'pronto' ? <Check size={15} /> : <Download size={15} />}
        </span>
        <span className="order-notas-texto">
          {estado.fase === 'baixando' ? 'Baixando…' : estado.fase === 'pronto' ? 'Baixado' : notas.length === 1 ? 'Baixar nota' : 'Baixar notas'}
        </span>
        <span className="order-notas-conta">
          {estado.fase === 'baixando' ? `${feitas} de ${notas.length}` : `${notas.length} PDF`}
        </span>
      </button>
      {faltando.length > 0 && (
        <p className="order-notas-faltam" role="status">
          <TriangleAlert size={13} aria-hidden="true" />
          Sem PDF: NF {faltando.join(', ')}
        </p>
      )}
    </div>
  );
}
