import { Fragment, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { proximaEntrega, progressoDoCarro, SITUACAO_LABEL, situacaoDoCarro } from '../../cargas/visoes';
import { isEscDelivery, TYPE_CLASS, TYPE_SOURCE, type Order } from '../../types';
import { fmtDate, fmtKg } from '../../utils';
import { SeloProrrogacao } from '../SeloProrrogacao';
import { AnotacaoEntrega } from './AnotacaoEntrega';

interface Props {
  carros: Order[];
  onOpenOrder: (id: string) => void;
}

/** Uma linha por carro (pedido). A linha inteira abre o pedido; o número é o botão para o teclado. */
export function CarrosLista({ carros, onOpenOrder }: Props) {
  const [abertos, setAbertos] = useState<ReadonlySet<string>>(new Set());
  const alternar = (id: string) =>
    setAbertos((atuais) => {
      const proximos = new Set(atuais);
      if (!proximos.delete(id)) proximos.add(id);
      return proximos;
    });
  if (carros.length === 0) return <p className="hint">Nenhum carro nesse período.</p>;

  return (
    <div className="cargas-tabela-rolagem">
      <table className="cargas-tabela">
        <thead>
          <tr>
            <th aria-label="Anotações" />
            <th>Pedido</th>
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
            const entregas = carro.deliveries.filter((entrega) => !isEscDelivery(carro, entrega.name));
            const aberto = abertos.has(carro.id);
            const comAnotacao = entregas.some((entrega) => entrega.listNote);
            return (
              <Fragment key={carro.id}>
              <tr onClick={() => onOpenOrder(carro.id)}>
                <td className="cargas-anotacao-seta">
                  {entregas.length > 0 && (
                    <button
                      type="button"
                      className={`cargas-seta ${aberto ? 'aberta' : ''}`}
                      aria-expanded={aberto}
                      aria-label={`${aberto ? 'Fechar' : 'Abrir'} anotações do pedido ${carro.number}`}
                      onClick={(evento) => {
                        evento.stopPropagation();
                        alternar(carro.id);
                      }}
                    >
                      <ChevronRight size={15} aria-hidden="true" />
                      {comAnotacao && <i className="cargas-ponto" title="Há anotações" />}
                    </button>
                  )}
                </td>
                <td>
                  <span className={`type-pill ${TYPE_CLASS[carro.type]}`}>{TYPE_SOURCE[carro.type]}</span>{' '}
                  <button type="button" className="link" aria-label={`Abrir pedido ${carro.number}`}>
                    {carro.number}
                  </button>{' '}
                  <SeloProrrogacao order={carro} />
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
              {aberto && (
                <tr className="cargas-anotacoes-linha">
                  <td colSpan={9}>
                    <div className="cargas-anotacoes">
                      {entregas.map((entrega) => (
                        <AnotacaoEntrega key={entrega.seq} carro={carro} entrega={entrega} />
                      ))}
                    </div>
                  </td>
                </tr>
              )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
