const JANELA_DIAS = 3;
const DIA_MS = 86_400_000;
const pad = (n) => String(n).padStart(2, '0');

const localISO = (data) =>
  `${data.getFullYear()}-${pad(data.getMonth() + 1)}-${pad(data.getDate())}T${pad(data.getHours())}:${pad(data.getMinutes())}`;

const pertoDoPedido = (instante, pedido) => {
  const datas = [pedido.shipDate, pedido.deliveryDate]
    .map((dia) => (dia ? Date.parse(`${dia}T12:00:00`) : NaN))
    .filter(Number.isFinite);
  return datas.some((data) => Math.abs(instante - data) / DIA_MS <= JANELA_DIAS);
};

/**
 * Saída do carro = menor emissão (com hora) entre as notas autorizadas do pedido que estão a até 3 dias
 * do embarque ou da entrega. Devolve `AAAA-MM-DDTHH:MM` na hora local do servidor, ou `null`.
 */
export function saidaDoCarro(notas, pedido) {
  const instantes = (notas ?? [])
    .filter((nota) => nota.situacao === 'autorizada')
    .map((nota) => Date.parse(String(nota.emissao ?? '')))
    .filter((instante) => Number.isFinite(instante) && pertoDoPedido(instante, pedido));
  if (instantes.length === 0) return null;
  return localISO(new Date(Math.min(...instantes)));
}
