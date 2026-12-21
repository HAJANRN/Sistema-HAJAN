import { db } from '../db';
import { outrosComAInstrucao, perguntaInstrucaoRepetida } from '../instrucaoRepetida';
import { faltaInstrucao } from '../semInstrucao';
import { patchOrderFields } from '../sync';
import type { Order } from '../types';

/** Confirma a sugestão; se a Inst. Filial já está em outro pedido, pergunta antes de salvar. */
async function confirmarInstrucao(order: Order, instFilial: string) {
  const pedidos = await db.orders.toArray().catch(() => [] as Order[]); // sem a conferência a instrução ainda é salva
  const outros = outrosComAInstrucao(pedidos, order.id, instFilial);
  if (outros.length && !window.confirm(perguntaInstrucaoRepetida(instFilial, outros))) return;
  await patchOrderFields(order, { branchInstruction: instFilial });
}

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
                onClick={() => void confirmarInstrucao(order, s.instFilial)}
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
