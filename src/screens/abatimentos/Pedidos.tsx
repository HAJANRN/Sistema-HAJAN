import { dataBr, dinheiro } from '../../abatimentos/regras';
import type { Pedido } from '../../abatimentos/tipos';
import { AcoesDoPedido } from './AcoesDoPedido';

const SITUACOES: Record<Pedido['situacao'], string> = {
  pedido: 'Aguardando a JBS',
  conferir: 'Conferir: o boleto sumiu da lista',
  entrou: 'Desconto feito',
  cancelado: 'Cancelado',
};

export function Pedidos({ pedidos, onMudou, onErro }: { pedidos: Pedido[]; onMudou: () => Promise<void>; onErro: (texto: string) => void }) {
  const vivos = pedidos.filter((p) => p.situacao !== 'cancelado');
  if (!vivos.length) return <section className="empty"><h3>Nenhum pedido aguardando</h3></section>;

  return (
    <ul className="abat-lista">
      {vivos.map((p) => (
        <li key={p.id} className="card">
          <div className="abat-topo">
            <span>
              {p.cliente.nome}
              <small>
                Desconto no boleto da nota {p.nf}, que vence em {dataBr(p.vencimento)}
              </small>
              <small>
                Enviado em {new Date(p.criadoEm).toLocaleDateString('pt-BR')} {p.foraDoSistema ? 'fora do sistema' : `por ${p.por}`}
              </small>
            </span>
            <strong>{dinheiro(p.total)}</strong>
          </div>
          <span className={`abat-selo ${p.situacao}`}>{SITUACOES[p.situacao]}</span>
          <AcoesDoPedido pedido={p} onMudou={onMudou} onErro={onErro} />
        </li>
      ))}
    </ul>
  );
}
