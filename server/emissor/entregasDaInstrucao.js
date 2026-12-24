/** Quais entregas de um pedido feito são desta instrução: a mesma regra vale para o aviso e para o botão. */
const apenasDigitos = (v) => String(v ?? '').replace(/\D/g, '');

export function entregasDaInstrucao(clone, instrucao) {
  const filial = apenasDigitos(instrucao.instFilial);
  const entregas = clone.entregas ?? [];
  const pelaFilial = entregas.filter((e) => filial && apenasDigitos(e.inst_filial) === filial);
  if (pelaFilial.length) return new Set(pelaFilial);
  const numeros = new Set((instrucao.pedidosJbs ?? []).map(String));
  // pedido JBS dividido em cargas: a entrega que está na Inst. Filial de outra carga não é desta
  const deOutraCarga = (e) => (instrucao.outrasCargas?.[e.pedido_jbs] ?? []).map(apenasDigitos).includes(apenasDigitos(e.inst_filial));
  return new Set(entregas.filter((e) => numeros.has(String(e.pedido_jbs ?? '')) && !deOutraCarga(e)));
}
