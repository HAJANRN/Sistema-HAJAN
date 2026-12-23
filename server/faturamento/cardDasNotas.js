/**
 * Cria em Cargas o cartão de uma carga de "Notas sem pedido": um por Inst. Filial, numerado por
 * ela, com uma entrega por cliente das notas. Sem planilha no S:, o importador não mexe nele.
 */
import { orderIdOf } from '../parsers/orderXlsx.js';
import { definirInstrucaoDoCard, getOrder, upsertOrder } from '../base/store.js';

const erro = (mensagem, status = 400) => Object.assign(new Error(mensagem), { status, publico: true });
const soDigitos = (valor) => String(valor ?? '').replace(/\D/g, '');

/** [{ name, weightKg }] por destinatário; sem o nome nas notas (só o relatório), vem dos clientes. */
function entregasDas(notas, carga) {
  const porCliente = new Map();
  for (const nota of notas) {
    const nome = String(nota.destinatario ?? '').trim();
    if (nome) porCliente.set(nome, (porCliente.get(nome) ?? 0) + (Number(nota.peso_liquido) || 0));
  }
  const lista = porCliente.size ? [...porCliente] : carga.clientes.map((nome, i) => [nome, i ? 0 : carga.kg]);
  return lista.map(([name, kg], i) => ({ seq: i + 1, name, city: '', uf: '', weightKg: Math.round(kg * 1000) / 1000 || null }));
}

export function criarCardDasNotas(carga) {
  if (!carga?.filiais?.length || carga.filiais.some((f) => !Number(soDigitos(f.instFilial)))) {
    throw erro('essa carga não tem instrução filial para virar card');
  }
  const pedidos = carga.filiais.map(({ instFilial, unidade }) => {
    const filial = soDigitos(instFilial);
    const route = String(unidade || 'NF').trim().toUpperCase();
    const notas = carga.notas.filter((n) => !n.inst_filial || soDigitos(n.inst_filial) === filial);
    const pedido = {
      type: 'CXS',
      number: Number(filial),
      revision: 'R0',
      route,
      shipDate: carga.data,
      deliveryDate: carga.data,
      deliveries: entregasDas(notas, carga),
    };
    return { ...pedido, id: orderIdOf(pedido), filial };
  });
  if (pedidos.some((p) => getOrder(p.id))) throw erro('esse card já existe em Cargas', 409);
  if (pedidos.some((p) => !p.deliveries.length)) throw erro('as notas não trazem o cliente: não dá para montar o card');
  for (const { filial, ...pedido } of pedidos) {
    upsertOrder(pedido, { file: null, mtime: 0 });
    definirInstrucaoDoCard(pedido.id, filial);
  }
  return { ids: pedidos.map((p) => p.id), numero: pedidos.map((p) => p.number).join(', ') };
}
