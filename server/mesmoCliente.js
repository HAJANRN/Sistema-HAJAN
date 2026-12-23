/** Duas primeiras palavras, sem acento: o número de NF se repete entre unidades e o cliente desempata. */
const doCliente = (v) =>
  String(v ?? '').trim().normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().split(/\s+/).slice(0, 2).join(' ');
export const mesmoCliente = (a, b) => doCliente(a) === doCliente(b);
