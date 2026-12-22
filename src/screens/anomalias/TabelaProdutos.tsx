import { totaisItens } from '../../anomalias/ce';
import { itemVazio, paraItens, type ItemForm } from '../../anomalias/formulario';
import { quebraTolerada } from '../../anomalias/regras';
import { fmtMoney } from '../../utils';

const ROTULO: Record<keyof ItemForm, string> = { produto: 'Produto', faturado_kg: 'Faturado (kg)', quebra_kg: 'Faltante (kg)', preco: 'Preço (R$/kg)' };
const CAMPOS = ['produto', 'faturado_kg', 'quebra_kg', 'preco'] as const;
const kg = (n: number) => n.toLocaleString('pt-BR', { maximumFractionDigits: 3 });

export function TabelaProdutos({ itens, onMudar }: { itens: ItemForm[]; onMudar: (itens: ItemForm[]) => void }) {
  const totais = totaisItens(paraItens(itens));
  const mudar = (i: number, campo: keyof ItemForm, valor: string) =>
    onMudar(itens.map((item, j) => (j === i ? { ...item, [campo]: valor } : item)));

  return (
    <>
      <table className="anomalia-itens">
        <thead>
          <tr>
            {CAMPOS.map((campo) => (
              <th key={campo}>{ROTULO[campo]}</th>
            ))}
            <th aria-label="Remover" />
          </tr>
        </thead>
        <tbody>
          {itens.map((item, i) => (
            <tr key={i}>
              {CAMPOS.map((campo) => (
                <td key={campo}>
                  <input
                    aria-label={`${ROTULO[campo]} do item ${i + 1}`}
                    inputMode={campo === 'produto' ? undefined : 'decimal'}
                    value={item[campo]}
                    onChange={(e) => mudar(i, campo, e.target.value)}
                  />
                </td>
              ))}
              <td>
                <button type="button" className="btn ghost" onClick={() => onMudar(itens.filter((_, j) => j !== i))}>
                  Remover
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="hint" aria-live="polite">
        <button type="button" className="btn ghost" onClick={() => onMudar([...itens, itemVazio()])}>
          Adicionar produto
        </button>{' '}
        Quebra: {kg(totais.quebra_kg)} kg de {kg(totais.faturado_kg)} kg ({totais.percentual.toLocaleString('pt-BR')}%) · {fmtMoney(totais.valor)}
        {totais.quebra_kg > 0 && quebraTolerada(totais.percentual) && <em className="anomalia-tolerado"> tolerado (abaixo de 1%)</em>}
      </p>
    </>
  );
}
