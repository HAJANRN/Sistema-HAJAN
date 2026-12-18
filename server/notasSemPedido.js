/**
 * Notas do Drive que chegaram e não pertencem a nenhum pedido. Uma nota tem pedido quando
 * a Inst. Filial dela é a instrução de algum pedido, ou quando o número (casamento) dela está
 * entre as notas do faturamento de algum pedido. O resto fica sem pedido, agrupado por carga.
 */
const soDigitos = (t) => String(t ?? '').replace(/\D/g, '');

/**
 * @param {Array<{chave: string, numero: string, casamento: string|null, inst_filial: string|null, emissao: string|null, destinatario: string|null, valor: number|null, peso_liquido: number|null, placa_veiculo?: string|null}>} notas
 * @param {Iterable<string>} instrucoesDosPedidos instruções dos pedidos (qualquer formatação)
 * @param {Iterable<string>} casamentosFaturados "numero-serie" das notas do faturamento
 * @returns {Array<{instFilial: string|null, data: string|null, notas: object[], kg: number, valor: number, clientes: string[]}>}
 */
export function notasSemPedido(notas, instrucoesDosPedidos, casamentosFaturados) {
  const insts = new Set([...instrucoesDosPedidos].map(soDigitos).filter(Boolean));
  const casamentos = new Set(casamentosFaturados);
  const grupos = new Map();
  for (const nota of notas) {
    const inst = soDigitos(nota.inst_filial);
    if (inst && insts.has(inst)) continue;
    if (nota.casamento && casamentos.has(nota.casamento)) continue;
    const chave = inst || `nota:${nota.chave}`;
    const grupo = grupos.get(chave) ?? { instFilial: inst || null, data: null, notas: [], kg: 0, valor: 0, clientes: new Set() };
    grupo.notas.push(nota);
    grupo.kg += Number(nota.peso_liquido) || 0;
    grupo.valor += Number(nota.valor) || 0;
    if (nota.destinatario) grupo.clientes.add(String(nota.destinatario).trim());
    const dia = String(nota.emissao ?? '').slice(0, 10) || null;
    if (dia && (!grupo.data || dia < grupo.data)) grupo.data = dia;
    grupos.set(chave, grupo);
  }
  return [...grupos.values()]
    .map((g) => ({
      ...g,
      kg: Math.round(g.kg * 1000) / 1000,
      valor: Math.round(g.valor * 100) / 100,
      clientes: [...g.clientes],
    }))
    .sort((a, b) => String(b.data ?? '').localeCompare(String(a.data ?? '')));
}

/** O pedido de instrução vale a partir deste mês: o que é mais antigo não aparece. */
export const INICIO_DO_PAINEL = '2026-12-01';

/**
 * Só as cargas de caixaria (Inst. Filial que a carteira da JBS lista), juntas por instrução.
 * @returns [{ instrucao, filiais: [{ instFilial, unidade }], data, notas, kg, valor, clientes }]
 */
export function cargasDeCaixaria(grupos, instrucoesDaCarteira, desde = INICIO_DO_PAINEL) {
  const porFilial = new Map(instrucoesDaCarteira.map((i) => [soDigitos(i.inst_filial), i]));
  const porInstrucao = new Map();
  for (const g of grupos) {
    const salva = g.instFilial ? porFilial.get(g.instFilial) : undefined;
    if (!salva || !g.data || g.data < desde) continue;
    const instrucao = String(salva.instrucao);
    const atual = porInstrucao.get(instrucao) ?? { instrucao, filiais: [], data: null, notas: [], kg: 0, valor: 0, clientes: [] };
    porInstrucao.set(instrucao, {
      instrucao,
      filiais: [...atual.filiais, { instFilial: g.instFilial, unidade: String(salva.unidade ?? '') }],
      data: [atual.data, g.data].filter(Boolean).sort()[0] ?? null,
      notas: [...atual.notas, ...g.notas],
      kg: Math.round((atual.kg + g.kg) * 1000) / 1000,
      valor: Math.round((atual.valor + g.valor) * 100) / 100,
      clientes: [...new Set([...atual.clientes, ...g.clientes])],
    });
  }
  return [...porInstrucao.values()];
}
