import { faltaInstrucao } from '../semInstrucao';
import { patchOrderFields } from '../sync';
import type { Order } from '../types';

const diaMes = (iso: string) => iso.slice(0, 10).split('-').reverse().slice(0, 2).join('/');

/** Aviso do cartão de caixaria sem instrução, com as sugestões das notas para confirmar. */
export function SemInstrucao({ order }: { order: Order }) {
  if (!faltaInstrucao(order)) return null;
  const sugestoes = order.instrucaoSugerida ?? [];
  return (
    <section className="sem-instrucao" aria-label="Pedido sem instrução">
      <p>
        <strong>Sem instrução</strong>
        {sugestoes.length ? ': confira e confirme qual é.' : ': as notas ainda não indicam qual é.'}
      </p>
      {sugestoes.length > 0 && (
        <ul>
          {sugestoes.map((s) => (
            <li key={s.instFilial}>
              <span>
                <b>{s.instFilial}</b>
                <small>
                  nota de {diaMes(s.emissao)}
                  {s.placa ? ` · placa ${s.placa}` : ''} · {s.clientes.join(', ')}
                </small>
              </span>
              <button
                type="button"
                className="btn ghost small"
                onClick={() => void patchOrderFields(order, { branchInstruction: s.instFilial })}
              >
                Confirmar
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
