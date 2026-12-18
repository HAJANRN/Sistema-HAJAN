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

type InstrucaoDaLista = InstrucaoPedida & { status: { tipo: string; mudancas?: string[] }; pdfRecebido: boolean };

/** Já tem pedido, mas a JBS mudou algo (carro, instrução, datas, produtos, entregas): vale pedir a instrução nova. */
export const mudouDepoisDoPedido = (i: Pick<InstrucaoDaLista, 'status'>): boolean =>
  i.status.tipo === 'gerado' && (i.status.mudancas?.length ?? 0) > 0;

/**
 * O que vem marcado: toda Inst. Filial ainda sem pedido HAJAN ligado a ela (a "provável" também,
 * porque só as datas batem) e a que já tem pedido mas mudou na JBS, menos a que já teve o PDF recebido.
 */
export function instrucoesAPedir(instrucoes: InstrucaoDaLista[]): Set<string> {
  return new Set(
    instrucoes.filter((i) => (i.status.tipo !== 'gerado' || mudouDepoisDoPedido(i)) && !i.pdfRecebido).map(linhaDaInstrucao),
  );
}

/** O padrão acima com o que o usuário mudou à mão (chave: a linha da instrução). */
export function instrucoesMarcadas(
  instrucoes: Parameters<typeof instrucoesAPedir>[0],
  escolhas: Record<string, boolean>,
): Set<string> {
  const padrao = instrucoesAPedir(instrucoes);
  return new Set(instrucoes.map(linhaDaInstrucao).filter((chave) => escolhas[chave] ?? padrao.has(chave)));
}

export function textoDaSolicitacao(
  instrucoes: InstrucaoPedida[],
  { hora, assinatura }: { hora: number; assinatura: string },
): string {
  const linhas = [...new Set(instrucoes.map(linhaDaInstrucao))];
  const pedido = linhas.length > 1 ? 'os arquivos PDF das seguintes instruções:' : 'o arquivo PDF da seguinte instrução:';
  const fecho = ['Atenciosamente,', assinatura.trim()].filter(Boolean).join('\n');
  return [`${saudacao(hora)},`, `Prezado Leandro, por favor encaminhar ${pedido}`, '', ...linhas, '', fecho].join('\n');
}

export interface CargaParaPedir {
  instrucao: string;
  filiais: { instFilial: string; unidade: string }[];
}

/** E-mail que pede as instruções fechadas das notas que chegaram sem pedido HAJAN. */
export function textoDasCargasSemPedido(cargas: CargaParaPedir[], opcoes: { hora: number; assinatura: string }): string {
  return textoDaSolicitacao(
    cargas.flatMap((c) => c.filiais.map((f) => ({ instrucao: c.instrucao, unidade: f.unidade, instFilial: f.instFilial }))),
    opcoes,
  );
}
