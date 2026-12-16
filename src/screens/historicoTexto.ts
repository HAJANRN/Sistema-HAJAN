export const LIMITE_HISTORICO = 20000;
const LINHA = /^(\d{2}\/\d{2}\/\d{4}) (\d{2}:\d{2}) · ([^·]+?) · (.*)$/;
const AUTOMATICA = /^(Entrega \d+ |Placas: |Instrução da filial: )/;

export interface RegistroHistorico {
  chave: string;
  data: string | null;
  hora: string | null;
  autor: string | null;
  texto: string;
  automatico: boolean;
}

/** Nome que aparece ao lado do registro: o de quem fez a mudança, também nas linhas automáticas. */
export const quemAssina = (registro: RegistroHistorico) => registro.autor ?? '';

/** Quebra o texto do histórico em registros; linhas sem carimbo aparecem como texto livre. */
export function lerHistorico(texto: string | null | undefined): RegistroHistorico[] {
  return String(texto ?? '')
    .split(/\r?\n/)
    .map((linha, i) => ({ linha: linha.trim(), i }))
    .filter(({ linha }) => linha)
    .map(({ linha, i }) => {
      const m = linha.match(LINHA);
      const corpo = m ? m[4] : linha;
      return {
        chave: `${i}-${linha}`,
        data: m?.[1] ?? null,
        hora: m?.[2] ?? null,
        autor: m?.[3]?.trim() ?? null,
        texto: corpo,
        automatico: AUTOMATICA.test(corpo),
      };
    })
    .reverse();
}

