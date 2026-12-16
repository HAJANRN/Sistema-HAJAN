import { proximaEntrega, progressoDoCarro, SITUACAO_LABEL, SITUACOES, situacaoDoCarro, type Situacao } from '../../cargas/visoes';
import { STATUS_LABEL, TYPE_CLASS, TYPE_SOURCE, type Order } from '../../types';
import { fmtDate } from '../../utils';
import { SeloProrrogacao } from '../SeloProrrogacao';

interface Props {
  carros: Order[];
  onOpenOrder: (id: string) => void;
}

function CartaoCarro({ carro, onOpenOrder }: { carro: Order; onOpenOrder: (id: string) => void }) {
  const { feitas, total } = progressoDoCarro(carro);
  const proxima = proximaEntrega(carro);
  return (
    <button type="button" className="cargas-cartao" onClick={() => onOpenOrder(carro.id)} aria-label={`Abrir pedido ${carro.number}`}>
      <span className="cargas-cartao-topo">
        <span className={`type-pill ${TYPE_CLASS[carro.type]}`}>{TYPE_SOURCE[carro.type]}</span>
        <strong>{carro.number}</strong>
        <span className="cargas-cartao-data">{fmtDate(carro.deliveryDate)}</span>
      </span>
      <SeloProrrogacao order={carro} />
      <span className="cargas-cartao-linha">
        {[carro.route, carro.plates].filter(Boolean).join(' · ') || '—'}
      </span>
      <span className="cargas-bolinhas" role="img" aria-label={`${feitas} de ${total} entregas feitas`}>
        {[...carro.deliveries]
          .sort((a, b) => a.seq - b.seq)
          .map((entrega) => (
            <span key={entrega.seq} className={`dot ${entrega.status}`} title={`${entrega.name}: ${STATUS_LABEL[entrega.status]}`} />
          ))}
      </span>
      <span className="cargas-cartao-linha">{proxima ? `Próxima: ${proxima.name} — ${proxima.city}` : 'Sem entregas abertas'}</span>
    </button>
  );
}

/** Quatro colunas por situação do carro. Somente leitura: clicar num cartão abre o pedido. */
export function CarrosQuadro({ carros, onOpenOrder }: Props) {
  const porSituacao = new Map<Situacao, Order[]>(SITUACOES.map((situacao) => [situacao, []]));
  for (const carro of carros) porSituacao.get(situacaoDoCarro(carro))?.push(carro);

  return (
    <div className="cargas-quadro">
      {SITUACOES.map((situacao) => {
        const lista = porSituacao.get(situacao) ?? [];
        return (
          <section key={situacao} className="cargas-coluna" aria-label={`${SITUACAO_LABEL[situacao]}: ${lista.length} carros`}>
            <h3 className={`cargas-coluna-titulo ${situacao}`}>
              {SITUACAO_LABEL[situacao]} <span className="cargas-coluna-contagem">{lista.length}</span>
            </h3>
            {lista.length === 0 ? <p className="hint">Nenhum carro</p> : lista.map((carro) => <CartaoCarro key={carro.id} carro={carro} onOpenOrder={onOpenOrder} />)}
          </section>
        );
      })}
    </div>
  );
}
