import type { Dispatch } from 'react';
import { ehEsc } from '../../emissor/calculo';
import { paradasDoPedido, temPcs, type Acao, type Estado } from '../../emissor/estado';
import type { BaseEmissor } from '../../emissor/tipos';
import type { CadastroDoPedido } from '../../api';
import { EntregaCard } from './EntregaCard';

interface Props {
  estado: Estado;
  base: BaseEmissor;
  dispatch: Dispatch<Acao>;
  onCadastro: (entidade: 'cliente' | 'produto', depois: CadastroDoPedido, antes: CadastroDoPedido) => void;
}

/** Os blocos de entrega; em PÇS, as notas fiscais da mesma parada ficam juntas sob um título só. */
export function ListaDeEntregas({ estado, base, dispatch, onCadastro }: Props) {
  const paradas = paradasDoPedido(estado);
  const ordem = paradas.flat();
  const pcs = temPcs(estado);
  return (
    <>
      {paradas.map((notas, i) => {
        const cartoes = notas.map((entrega, n) => (
          <EntregaCard
            key={entrega.id}
            entrega={entrega}
            indice={ordem.indexOf(entrega)}
            total={ordem.length}
            titulo={notas.length > 1 ? `Nota ${n + 1} de ${notas.length}` : `Entrega ${i + 1}`}
            notas={pcs ? { atual: n, total: notas.length } : undefined}
            semDadosDaParada={n > 0}
            base={base}
            dispatch={dispatch}
            onCadastro={onCadastro}
          />
        ));
        const outraNota = pcs && !ehEsc(notas[0].cliente) && !ehEsc(notas[0].destino) && notas[0].cliente !== '' && (
          <button
            key={`${notas[0].id}-nota`}
            type="button"
            className="btn ghost small emissor-outra-nota"
            onClick={() => dispatch({ tipo: 'novaNota', entregaId: notas[0].id })}
          >
            + Outra nota fiscal
          </button>
        );
        if (notas.length === 1) return [...cartoes, outraNota];
        return (
          <section className="emissor-parada" key={notas[0].id} aria-label={`Entrega ${i + 1}`}>
            <h3>
              Entrega {i + 1} · {notas[0].operacao === 3 && notas[0].destino !== 'SEM DESTINO' ? notas[0].destino : notas[0].cliente}{' '}
              <em>{notas.length} notas fiscais</em>
            </h3>
            {cartoes}
            {outraNota}
          </section>
        );
      })}
    </>
  );
}
