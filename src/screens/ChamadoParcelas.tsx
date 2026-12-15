import { diasEntre, MAX_DIAS, MAX_PARCELAS, somarDias, type Parcela } from '../cargas/chamadoProrrogacao';

/** Linha digitada: o valor fica como texto até virar número. */
export interface LinhaParcela {
  valor: string;
  vencimento: string;
  novaData: string;
}

export const linhasVazias = (): LinhaParcela[] =>
  Array.from({ length: MAX_PARCELAS }, () => ({ valor: '', vencimento: '', novaData: '' }));

const preenchida = (linha: LinhaParcela) => linha.valor.trim() !== '' || linha.vencimento !== '';
const valorDe = (linha: LinhaParcela) => Number(linha.valor.replace(',', '.'));
const linhaCompleta = (linha: LinhaParcela) => {
  const valor = valorDe(linha);
  if (!Number.isFinite(valor) || valor <= 0 || !linha.vencimento || diasEntre(linha.vencimento, linha.vencimento) !== 0) return false;
  if (!linha.novaData) return true;
  const dias = diasEntre(linha.vencimento, linha.novaData);
  return dias != null && dias >= 1 && dias <= MAX_DIAS;
};

/** Só as linhas mexidas, já como número; as vazias não entram. */
export const parcelasDe = (linhas: LinhaParcela[]): Parcela[] =>
  linhas
    .filter(preenchida)
    .map((linha) => ({
      valor: Number.isFinite(valorDe(linha)) ? valorDe(linha) : 0,
      vencimento: linha.vencimento,
      novaData: linha.novaData || undefined,
      dias: linha.novaData ? diasEntre(linha.vencimento, linha.novaData) ?? undefined : undefined,
    }));

/** Nota completa: ao menos uma parcela e nenhuma pela metade. */
export const notaCompleta = (linhas: LinhaParcela[]): boolean =>
  linhas.some(preenchida) && linhas.filter(preenchida).every(linhaCompleta);

interface Props {
  nota: string;
  linhas: LinhaParcela[];
  dias: number;
  onMudar: (linhas: LinhaParcela[]) => void;
}

/** Grade de até 3 parcelas (valor e vencimento) de uma nota, com a nova data calculada. */
export function ChamadoParcelas({ nota, linhas, dias, onMudar }: Props) {
  const mudar = (indice: number, campo: keyof LinhaParcela, valor: string) =>
    onMudar(
      linhas.map((linha, i) =>
        i === indice
          ? { ...linha, [campo]: valor, ...(campo === 'vencimento' ? { novaData: '' } : {}) }
          : linha,
      ),
    );
  const novaData = (linha: LinhaParcela) =>
    linha.novaData || (linha.vencimento && dias > 0 ? somarDias(linha.vencimento, dias) : '');
  return (
    <fieldset className="chamado-parcelas">
      <legend>Nota {nota}</legend>
      {linhas.map((linha, i) => (
        <div key={i} className="chamado-parcela">
          <label>
            <span>Valor</span>
            <input type="number" min={0} step="0.01" aria-label={`Valor da parcela ${i + 1} da nota ${nota}`} value={linha.valor} onChange={(e) => mudar(i, 'valor', e.target.value)} />
          </label>
          <label>
            <span>Vencimento</span>
            <input type="date" aria-label={`Vencimento da parcela ${i + 1} da nota ${nota}`} value={linha.vencimento} onChange={(e) => mudar(i, 'vencimento', e.target.value)} />
          </label>
          <label>
            <span>Nova data</span>
            <input
              type="date"
              aria-label={`Nova data da parcela ${i + 1} da nota ${nota}`}
              value={novaData(linha)}
              min={linha.vencimento ? somarDias(linha.vencimento, 1) : undefined}
              max={linha.vencimento ? somarDias(linha.vencimento, MAX_DIAS) : undefined}
              onChange={(e) => mudar(i, 'novaData', e.target.value)}
            />
          </label>
          {!novaData(linha) && <span className="hint">Informe os dias para calcular a nova data.</span>}
        </div>
      ))}
    </fieldset>
  );
}
