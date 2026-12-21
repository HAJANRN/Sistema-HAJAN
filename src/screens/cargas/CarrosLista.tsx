import { proximaEntrega, progressoDoCarro, SITUACAO_LABEL, situacaoDoCarro } from '../../cargas/visoes';
import { TYPE_CLASS, TYPE_SOURCE, type Order } from '../../types';
import { fmtDate, fmtKg } from '../../utils';
import { SeloProrrogacao } from '../SeloProrrogacao';
import { NotaDoPedido } from './NotaDoPedido';

interface Props {
  carros: Order[];
  onOpenOrder: (id: string) => void;
}

/** Uma linha por carro (pedido). A linha inteira abre o pedido; o número é o botão para o teclado. */
export function CarrosLista({ carros, onOpenOrder }: Props) {
  if (carros.length === 0) return <p className="hint">Nenhum carro nesse período.</p>;

  return (
    <div className="cargas-tabela-rolagem">
      <table className="cargas-tabela">
        <thead>
          <tr>
            <th>Pedido</th>
            <th className="coluna-anotacao">Anotação</th>
            <th>Rota</th>
            <th>Placas</th>
            <th>Entrega</th>
            <th>Situação</th>
            <th className="num">Entregas</th>
            <th>Próxima entrega</th>
            <th className="num">Kg</th>
          </tr>
        </thead>
        <tbody>
          {carros.map((carro) => {
            const situacao = situacaoDoCarro(carro);
            const { feitas, total } = progressoDoCarro(carro);
            const proxima = proximaEntrega(carro);
            return (
              <tr key={carro.id} onClick={() => onOpenOrder(carro.id)}>
                <td>
                  <span className={`type-pill ${TYPE_CLASS[carro.type]}`}>{TYPE_SOURCE[carro.type]}</span>{' '}
                  <button type="button" className="link" aria-label={`Abrir pedido ${carro.number}`}>
                    {carro.number}
                  </button>{' '}
                  <SeloProrrogacao order={carro} />
                </td>
                <td className="coluna-anotacao">
                  <NotaDoPedido carro={carro} />
                </td>
                <td>{carro.route || '—'}</td>
                <td>{carro.plates || '—'}</td>
                <td>{fmtDate(carro.deliveryDate)}</td>
                <td>
                  <span className={`cargas-situacao ${situacao}`}>{SITUACAO_LABEL[situacao]}</span>
                </td>
                <td className="num">
                  {feitas}/{total}
                </td>
                <td>{proxima ? `${proxima.name} — ${proxima.city}` : '—'}</td>
                <td className="num">{fmtKg(carro.totalKg)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
