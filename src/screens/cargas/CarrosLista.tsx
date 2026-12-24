import { useState } from 'react';
import { ehOrdemValida, ordenarCarros, proximaOrdem, type CampoLista, type OrdemLista } from '../../cargas/ordemDaLista';
import { proximaEntrega, progressoDoCarro, SITUACAO_LABEL, situacaoDoCarro } from '../../cargas/visoes';
import { TYPE_CLASS, TYPE_SOURCE, type Order } from '../../types';
import { fmtDate, fmtKg } from '../../utils';
import { SeloProrrogacao } from '../SeloProrrogacao';
import { NotaDoPedido } from './NotaDoPedido';

interface Props {
  carros: Order[];
  onOpenOrder: (id: string) => void;
}

const ORDEM_KEY = 'cargas.ordemDaLista';

const COLUNAS: { titulo: string; campo?: CampoLista; classe?: string }[] = [
  { titulo: 'Pedido', campo: 'pedido' },
  { titulo: 'Anotação', classe: 'coluna-anotacao' },
  { titulo: 'Rota', campo: 'rota' },
  { titulo: 'Placas', campo: 'placas' },
  { titulo: 'Entrega', campo: 'entrega' },
  { titulo: 'Situação', campo: 'situacao' },
  { titulo: 'Entregas', campo: 'entregas', classe: 'num' },
  { titulo: 'Próxima entrega', campo: 'proxima' },
  { titulo: 'Kg', campo: 'kg', classe: 'num' },
];

function ordemSalva(): OrdemLista {
  try {
    const salva: unknown = JSON.parse(localStorage.getItem(ORDEM_KEY) ?? 'null');
    return ehOrdemValida(salva) ? salva : null;
  } catch {
    return null;
  }
}

/** Uma linha por carro (pedido). A linha inteira abre o pedido; o número é o botão para o teclado. */
export function CarrosLista({ carros, onOpenOrder }: Props) {
  const [ordem, setOrdem] = useState<OrdemLista>(ordemSalva);
  const ordenar = (campo: CampoLista) => {
    const nova = proximaOrdem(ordem, campo);
    localStorage.setItem(ORDEM_KEY, JSON.stringify(nova));
    setOrdem(nova);
  };

  if (carros.length === 0) return <p className="hint">Nenhum carro nesse período.</p>;

  return (
    <div className="cargas-tabela-rolagem">
      <table className="cargas-tabela">
        <thead>
          <tr>
            {COLUNAS.map(({ titulo, campo, classe }) => {
              if (!campo) return <th key={titulo} className={classe}>{titulo}</th>;
              const ativa = ordem?.campo === campo;
              return (
                <th key={titulo} className={classe} aria-sort={ativa ? (ordem.desc ? 'descending' : 'ascending') : 'none'}>
                  <button type="button" className="ordenar-coluna" title={`Ordenar por ${titulo}`} onClick={() => ordenar(campo)}>
                    {titulo}
                    <span aria-hidden="true">{ativa ? (ordem.desc ? '↓' : '↑') : '↕'}</span>
                  </button>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {ordenarCarros(carros, ordem).map((carro) => {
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
