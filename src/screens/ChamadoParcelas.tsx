import { dataBr, MAX_PARCELAS, somarDias, type Parcela } from '../cargas/chamadoProrrogacao';

/** Linha digitada: o valor fica como texto até virar número. */
export interface LinhaParcela {
  valor: string;
  vencimento: string;
}

export const linhasVazias = (): LinhaParcela[] => Array.from({ length: MAX_PARCELAS }, () => ({ valor: '', vencimento: '' }));

const preenchida = (linha: LinhaParcela) => linha.valor.trim() !== '' || linha.vencimento !== '';
const valorDe = (linha: LinhaParcela) => Number(linha.valor.replace(',', '.'));
const linhaCompleta = (linha: LinhaParcela) => valorDe(linha) > 0 && linha.vencimento !== '';

/** Só as linhas mexidas, já como número; as vazias não entram. */
export const parcelasDe = (linhas: LinhaParcela[]): Parcela[] =>
  linhas.filter(preenchida).map((l) => ({ valor: Number.isFinite(valorDe(l)) ? valorDe(l) : 0, vencimento: l.vencimento }));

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
    onMudar(linhas.map((l, i) => (i === indice ? { ...l, [campo]: valor } : l)));
  const novaData = (vencimento: string) => (vencimento && dias > 0 ? dataBr(somarDias(vencimento, dias)) : '') || '—';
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
          <span className="hint">Nova data: {novaData(linha.vencimento)}</span>
        </div>
      ))}
    </fieldset>
  );
}
