import { totaisItens } from '../../anomalias/ce';
import { arrumarNumero, itemVazio, paraItens, temQuebra, type ItemForm } from '../../anomalias/formulario';
import { quebraTolerada } from '../../anomalias/regras';
import { fmtMoney } from '../../utils';

const ROTULO: Record<keyof ItemForm, string> = { produto: 'Produto', faturado_kg: 'Faturado', quebra_kg: 'Faltante', preco: 'Preço por kg' };
const CAMPOS = ['produto', 'faturado_kg', 'quebra_kg', 'preco'] as const;
const kg = (n: number) => n.toLocaleString('pt-BR', { maximumFractionDigits: 3 });

type CampoNumeroProps = React.InputHTMLAttributes<HTMLInputElement> & {
  value: string;
  /** Recebe o texto já arrumado em pt-BR quando o campo perde o foco. */
  onArrumar: (texto: string) => void;
  dinheiro?: boolean;
};

/** Número com a unidade dentro do campo, alinhado à direita. */
export function CampoNumero({ dinheiro, onArrumar, className, ...props }: CampoNumeroProps) {
  return (
    <span className={className ? `anomalia-num ${className}` : 'anomalia-num'}>
      {dinheiro && <small aria-hidden="true">R$</small>}
      <input {...props} inputMode="decimal" onBlur={() => onArrumar(arrumarNumero(props.value, dinheiro ? 2 : 0))} />
      {!dinheiro && <small aria-hidden="true">kg</small>}
    </span>
  );
}

interface Props {
  itens: ItemForm[];
  onMudar: (itens: ItemForm[]) => void;
  /** Peso faltante de anomalia antiga, ainda sem quebra por produto. */
  jaLancado: string;
}

export function TabelaProdutos({ itens, onMudar, jaLancado }: Props) {
  const totais = totaisItens(paraItens(itens));
  // sem arredondar: 0,996% ainda é abaixo de 1% e não pode aparecer como "1%"
  const exato = totais.faturado_kg > 0 ? (totais.quebra_kg / totais.faturado_kg) * 100 : 0;
  const pct = exato < 1 ? Math.min(totais.percentual, 0.99) : totais.percentual;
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
                  {campo === 'produto' ? (
                    <input aria-label={`${ROTULO[campo]} do item ${i + 1}`} value={item[campo]} onChange={(e) => mudar(i, campo, e.target.value)} />
                  ) : (
                    <CampoNumero
                      aria-label={`${ROTULO[campo]} do item ${i + 1}`}
                      dinheiro={campo === 'preco'}
                      value={item[campo]}
                      onChange={(e) => mudar(i, campo, e.target.value)}
                      onArrumar={(texto) => texto !== item[campo] && mudar(i, campo, texto)}
                    />
                  )}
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
      {jaLancado && !temQuebra(itens) && (
        <p className="hint" role="status">
          Faltante já lançado: {jaLancado} kg. Distribua por produto.
        </p>
      )}
      <div className="anomalia-totais">
        <button type="button" className="btn ghost" onClick={() => onMudar([...itens, itemVazio()])}>
          Adicionar produto
        </button>
        <dl aria-live="polite">
          <div>
            <dt>Faturado</dt>
            <dd>{kg(totais.faturado_kg)} kg</dd>
          </div>
          <div>
            <dt>Quebra</dt>
            <dd>
              {kg(totais.quebra_kg)} kg <small>{pct.toLocaleString('pt-BR')}%</small>
              {totais.quebra_kg > 0 && quebraTolerada(exato) && <em className="anomalia-tolerado"> tolerado (abaixo de 1%)</em>}
            </dd>
          </div>
          <div>
            <dt>Valor da quebra</dt>
            <dd>{fmtMoney(totais.valor)}</dd>
          </div>
        </dl>
      </div>
    </>
  );
}
