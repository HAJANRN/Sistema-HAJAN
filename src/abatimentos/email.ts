import { dataBr, dinheiro } from './regras.ts';

export interface DadosDoEmail {
  cliente: { nome: string; cnpj: string };
  nf: string;
  vencimento: string;
  saldo: number;
  abatimento: number;
  solicitadoEm: string;
  /** hora local, para o cumprimento */
  hora: number;
  assinatura: string;
}

export const cnpjBr = (cnpj: string): string =>
  /^\d{14}$/.test(cnpj) ? cnpj.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5') : cnpj;

function partes(d: DadosDoEmail) {
  return {
    saudacao: `${d.hora < 12 ? 'Bom dia' : 'Boa tarde'}! Favor conceder abatimento (Vide Anexo Formulário):`,
    cliente: [d.cliente.nome, cnpjBr(d.cliente.cnpj)].filter(Boolean).join(' - '),
    linhas: [
      [`NF JBS ${d.nf} Vcto ${dataBr(d.vencimento)}`, dinheiro(d.saldo)],
      [`Abatimento ${dataBr(d.solicitadoEm)}`, `${dinheiro(d.abatimento)} -`],
      ['', dinheiro(d.saldo - d.abatimento)],
    ],
  };
}

export function montarEmail(d: DadosDoEmail): { assunto: string; corpo: string } {
  const { saudacao, cliente, linhas } = partes(d);
  const assunto = `Abatimento NF JBS ${d.nf} Vcto ${dataBr(d.vencimento)} (${d.cliente.nome} – Solicitação ${dataBr(d.solicitadoEm)})`;
  const corpo = [
    'Prezados (as),', '', saudacao, '', `• ${cliente}`, '',
    ...linhas.map(([rotulo, valor]) => (rotulo ? `${rotulo}    ${valor}` : valor)),
    '', 'Favor verificar, aguardamos retorno.', '', 'Atenciosamente,', d.assinatura,
  ].join('\n');
  return { assunto, corpo };
}

const escapar = (texto: string) => texto.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** O mesmo texto com o cliente em destaque e a conta alinhada, sem bordas. */
export function htmlDoEmail(d: DadosDoEmail): string {
  const { saudacao, cliente, linhas } = partes(d);
  const div = (texto: string) => `<div>${texto ? escapar(texto) : '<br>'}</div>`;
  const conta = linhas
    .map(([rotulo, valor], i) => {
      const traco = i === 1 ? ';border-bottom:1px solid #000' : '';
      return `<tr><td style="padding:2px 24px 2px 0">${escapar(rotulo)}</td><td style="padding:2px 0;text-align:right${traco}">${escapar(valor)}</td></tr>`;
    })
    .join('');
  return [
    div('Prezados (as),'), div(''), div(saudacao),
    `<ul><li><strong>${escapar(cliente)}</strong></li></ul>`,
    `<table style="border-collapse:collapse;margin-left:48px">${conta}</table>`,
    div(''), div('Favor verificar, aguardamos retorno.'), div(''), div('Atenciosamente,'),
    ...d.assinatura.split('\n').map(div),
  ].join('');
}
