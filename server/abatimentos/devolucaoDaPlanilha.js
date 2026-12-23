/** NF de devolução da anomalia pelas planilhas de RA e de APs da JBS (guardadas em abat_linhas). */
import { mesmoCliente } from '../cadastros/mesmoCliente.js';

const numero = (v) => String(v ?? '').replace(/\D/g, '').replace(/^0+/, '');

/** Só preenche campo vazio e nunca mistura duas devoluções: na dúvida, não mexe. */
export function completarDevolucao(anomalia, linhas) {
  const nf = numero(anomalia.nf);
  const daNf = linhas
    .map((l) => ({ nfd: numero(l.nfd), nf: numero(l.nfOrigem ?? l.nf), cliente: l.cliente ?? l.lojaNome, valor: l.nfOrigem ? l.valor : null }))
    .filter((l) => l.nfd && nf && l.nf === nf && mesmoCliente(l.cliente, anomalia.cliente));
  const escrita = numero(anomalia.nf_devolucao);
  const numeros = [...new Set(daNf.map((l) => l.nfd))];
  const nfd = escrita || (numeros.length === 1 ? numeros[0] : '');
  const valores = [...new Set(daNf.filter((l) => l.nfd === nfd && l.valor > 0).map((l) => l.valor))];
  return {
    ...anomalia,
    ...(!anomalia.nf_devolucao && nfd ? { nf_devolucao: nfd } : {}),
    ...(anomalia.valor_devolucao == null && valores.length === 1 ? { valor_devolucao: valores[0] / 100 } : {}),
  };
}
