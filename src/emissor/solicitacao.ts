/** Texto do e-mail que pede à Friboi os PDFs das instruções fechadas. */

export interface InstrucaoPedida {
  instrucao: string;
  unidade: string;
  instFilial: string;
}

const saudacao = (hora: number) => (hora < 12 ? 'Bom dia' : hora < 18 ? 'Boa tarde' : 'Boa noite');

/** "JBS - <instrução> (<sigla> - <Inst. Filial>)"; também identifica a instrução na tela. */
export const linhaDaInstrucao = (i: InstrucaoPedida): string =>
  `JBS - ${i.instrucao || 'sem instrução'} (${i.unidade || '?'} - ${i.instFilial || '?'})`;

export function textoDaSolicitacao(
  instrucoes: InstrucaoPedida[],
  { hora, assinatura }: { hora: number; assinatura: string },
): string {
  const linhas = [...new Set(instrucoes.map(linhaDaInstrucao))];
  const pedido = linhas.length > 1 ? 'os arquivos PDF das seguintes instruções:' : 'o arquivo PDF da seguinte instrução:';
  const fecho = ['Atenciosamente,', assinatura.trim()].filter(Boolean).join('\n');
  return [`${saudacao(hora)},`, `Prezado Leandro, por favor encaminhar ${pedido}`, '', ...linhas, '', fecho].join('\n');
}
