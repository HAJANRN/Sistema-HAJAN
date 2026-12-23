/** Duas primeiras palavras, sem acento e com "&" lido como "E" (três, quando a segunda é "E"): o número de NF se repete entre unidades e o cliente desempata. */
const doCliente = (v) =>
  String(v ?? '').trim().normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/&/g, ' E ').trim().split(/\s+/).slice(0, 3);
export const mesmoCliente = (a, b) => {
  const [x, y] = [doCliente(a), doCliente(b)];
  const quantas = x[1] === 'E' ? 3 : 2;
  return x.slice(0, quantas).join(' ') === y.slice(0, quantas).join(' ');
};
