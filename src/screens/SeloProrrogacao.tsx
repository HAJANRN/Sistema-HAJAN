import { useRef, useState, useSyncExternalStore } from 'react';
import { CalendarClock, CalendarCheck } from 'lucide-react';
import { api } from '../api';
import { estadoDoSelo, type ItemSelo, type PedidoDoSelo } from '../cargas/selosProrrogacao';
import '../selo-prorrogacao.css';

interface Selos {
  itens: ItemSelo[];
  importadaEm: string | null;
  podeImportar: boolean;
}

/** Uma busca só para todos os cartões da tela; refeita quando a tela volta a ser montada. */
let selos: Selos = { itens: [], importadaEm: null, podeImportar: false };
const ouvintes = new Set<() => void>();

export async function atualizarSelos() {
  try {
    selos = await api.selosProrrogacao();
    ouvintes.forEach((avisar) => avisar());
  } catch {
    // sem conexão: fica com o que já tinha
  }
}

function assinar(avisar: () => void) {
  if (!ouvintes.size) void atualizarSelos();
  ouvintes.add(avisar);
  return () => void ouvintes.delete(avisar);
}

const useSelos = () => useSyncExternalStore(assinar, () => selos);

export const useEstadoDoSelo = (order: PedidoDoSelo) => estadoDoSelo(useSelos().itens, order);

export function SeloProrrogacao({ order }: { order: PedidoDoSelo }) {
  const estado = estadoDoSelo(useSelos().itens, order);
  if (!estado) return null;
  const pendente = estado === 'pendente';
  const Icone = pendente ? CalendarClock : CalendarCheck;
  return (
    <span
      className={`selo-prorrogacao ${estado}`}
      title={pendente ? 'Prorrogação de boleto pedida e ainda não concluída' : 'Boleto prorrogado'}
    >
      <Icone size={13} aria-hidden="true" />
      {pendente ? 'Prorrogação pendente' : 'Prorrogado'}
    </span>
  );
}

/** No pedido pendente: a conclusão é marcada aqui, sem planilha. */
export function ConcluirProrrogacao({ order, linha, notas, aoMudar }: { order: PedidoDoSelo; linha?: number; notas?: string[]; aoMudar?: () => void }) {
  const pendente = estadoDoSelo(useSelos().itens, order) === 'pendente';
  const [aviso, setAviso] = useState('');
  if (!pendente) return null;

  const concluir = async () => {
    const qual = notas?.length ? `da NF ${notas.join(', ')}, ` : '';
    if (!window.confirm(`Marcar a prorrogação ${qual}do pedido ${order.type} ${order.number} como concluída?`)) return;
    setAviso('');
    try {
      await api.concluirProrrogacao({ tipo: order.type, numero: String(order.number), rota: order.route, linha });
      await atualizarSelos();
      aoMudar?.();
    } catch (erro) {
      setAviso(erro instanceof Error ? erro.message : 'Não consegui concluir a prorrogação.');
    }
  };

  return (
    <>
      <button type="button" className="btn ghost small" onClick={() => void concluir()}>
        Concluir prorrogação
      </button>
      {aviso && <span role="status">{aviso}</span>}
    </>
  );
}

/** Carga inicial, uma vez só: depois de importada o botão some. Só administração e TI veem. */
export function ImportarDevolucoes() {
  const { podeImportar, importadaEm } = useSelos();
  const campo = useRef<HTMLInputElement>(null);
  const [aviso, setAviso] = useState('');
  if (!podeImportar || (importadaEm && !aviso)) return null;

  const importar = async (arquivo: File | undefined) => {
    if (!arquivo) return;
    setAviso('Importando…');
    try {
      const { total, semLigacao } = await api.importarDevolucoes(arquivo);
      await atualizarSelos();
      setAviso(
        `${total} linha${total === 1 ? '' : 's'} com prorrogação importada${total === 1 ? '' : 's'}` +
          (semLigacao ? `; ${semLigacao} sem pedido nem nota ficaram de fora.` : '.'),
      );
    } catch (erro) {
      setAviso(erro instanceof Error ? erro.message : 'Não consegui importar a planilha.');
    }
  };

  return (
    <div className="importar-devolucoes">
      {!importadaEm && (
        <button type="button" className="btn ghost small" onClick={() => campo.current?.click()}>
          Carregar prorrogações antigas (uma vez)
        </button>
      )}
      <input
        ref={campo}
        type="file"
        accept=".xlsx"
        hidden
        onChange={(event) => {
          const arquivo = event.target.files?.[0];
          event.target.value = '';
          void importar(arquivo);
        }}
      />
      <span role="status">{aviso}</span>
    </div>
  );
}
