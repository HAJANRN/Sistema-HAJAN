import { useState } from 'react';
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

/** Quantas linhas mostrar: as já preenchidas, ao menos uma e as que a pessoa pediu, no máximo MAX_PARCELAS. */
const linhasVisiveis = (linhas: LinhaParcela[], pedidas: number) => {
  const ultima = linhas.reduce((fim, linha, i) => (preenchida(linha) ? i + 1 : fim), 0);
  return Math.min(MAX_PARCELAS, Math.max(1, ultima, pedidas));
};

/** Parcelas (valor e vencimento) de uma nota, com a nova data calculada; mostra só as que existem. */
export function ChamadoParcelas({ nota, linhas, dias, onMudar }: Props) {
  const [pedidas, setPedidas] = useState(1);
  const visiveis = linhasVisiveis(linhas, pedidas);
  const mudar = (indice: number, campo: keyof LinhaParcela, valor: string) =>
    onMudar(
      linhas.map((linha, i) =>
        i === indice
          ? { ...linha, [campo]: valor, ...(campo === 'vencimento' ? { novaData: '' } : {}) }
          : linha,
      ),
    );
  const tirarUltima = () => {
    onMudar(linhas.map((linha, i) => (i === visiveis - 1 ? { valor: '', vencimento: '', novaData: '' } : linha)));
    setPedidas(visiveis - 1);
  };
  const novaData = (linha: LinhaParcela) =>
    linha.novaData || (linha.vencimento && dias > 0 ? somarDias(linha.vencimento, dias) : '');
  return (
    <fieldset className="chamado-parcelas">
      <legend>Nota {nota}</legend>
      {linhas.slice(0, visiveis).map((linha, i) => (
        <div key={i} className="chamado-parcela">
          {visiveis > 1 && <strong className="chamado-parcela-titulo">Parcela {i + 1}</strong>}
          <label>
            <span>Valor (R$)</span>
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
        </div>
      ))}
      {dias <= 0 && <p className="hint">Informe os dias a prorrogar para calcular a nova data.</p>}
      <div className="chamado-parcelas-acoes">
        {visiveis < MAX_PARCELAS && (
          <button type="button" className="btn ghost" onClick={() => setPedidas(visiveis + 1)}>
            + Parcela
          </button>
        )}
        {visiveis > 1 && (
          <button type="button" className="btn ghost" onClick={tirarUltima}>
            Tirar parcela {visiveis}
          </button>
        )}
      </div>
    </fieldset>
  );
}
