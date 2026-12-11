/**
 * Todo pedido de caixaria precisa ter Inst. Filial. Para os que estão sem, sugere pelas notas
 * fiscais quais podem ser. Nada é gravado aqui: a pessoa confirma no cartão.
 */
/** Embarques anteriores a isto ficaram fora da conferência (pedido do usuário). */
export const DESDE = '2026-11-15';
const JANELA_DIAS = 7;
const MAXIMO = 3;
const DIA_MS = 86_400_000;

const soDigitos = (t) => String(t ?? '').replace(/\D/g, '');
const formatar = (d) => String(Number(d)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
const chave = (p) => `${p.type}|${p.number}|${p.route}`;
const isEsc = (nome) => /^ESC(\s|$)/i.test(String(nome ?? '').trim());

function dias(emissao, pedido) {
  const e = Date.parse(String(emissao).slice(0, 10));
  const datas = [pedido.ship_date, pedido.delivery_date].map((d) => Date.parse(String(d ?? '').slice(0, 10))).filter(Number.isFinite);
  return Number.isFinite(e) && datas.length ? Math.min(...datas.map((d) => Math.abs(d - e) / DIA_MS)) : Infinity;
}

function porInstrucao(notas) {
  const grupos = new Map();
  for (const n of notas) {
    const inst = soDigitos(n.inst_filial);
    if (!inst || !n.destinatario) continue;
    const g = grupos.get(inst) ?? { inst, clientes: new Set(), emissao: null, placas: new Set() };
    g.clientes.add(String(n.destinatario).trim());
    if (n.emissao && (!g.emissao || n.emissao < g.emissao)) g.emissao = n.emissao;
    if (n.placa_veiculo) g.placas.add(String(n.placa_veiculo).toUpperCase());
    grupos.set(inst, g);
  }
  return [...grupos.values()];
}

/** Candidatas de um pedido: ao menos metade dos clientes das notas está nele e a data é próxima. */
function candidatas(pedido, nomes, grupos, casar) {
  const doPedido = nomes.filter((n) => !isEsc(n));
  return grupos
    .map((g) => {
      const clientes = [...g.clientes];
      const achados = casar(clientes, doPedido);
      return { g, achados, dias: dias(g.emissao, pedido), parte: achados.length / clientes.length };
    })
    .filter((c) => c.achados.length && c.parte >= 0.5 && c.dias <= JANELA_DIAS)
    .sort((a, b) => b.achados.length - a.achados.length || b.parte - a.parte || a.dias - b.dias)
    .slice(0, MAXIMO)
    .map(({ g, achados }) => ({
      instFilial: formatar(g.inst),
      clientes: achados,
      emissao: String(g.emissao).slice(0, 10),
      placa: [...g.placas].join(' / ') || null,
    }));
}

/**
 * @returns {Map<string, object[]>} por id: só os pedidos de caixaria sem instrução (lista vazia
 * quando não há sugestão). `usadas` são as instruções que já estão em algum pedido.
 */
export function sugerirInstrucoes(pedidos, nomesPorPedido, notas, casar, usadas = new Set()) {
  const comInstrucao = new Set(pedidos.filter((p) => p.branch_instruction?.trim()).map(chave));
  const sem = pedidos.filter((p) => p.type === 'CXS' && String(p.ship_date ?? '') >= DESDE && !comInstrucao.has(chave(p)));
  const resultado = new Map();
  if (!sem.length) return resultado;
  const ocupadas = new Set([...usadas].map((u) => Number(soDigitos(u))));
  const livres = porInstrucao(notas).filter((g) => !ocupadas.has(Number(g.inst)));
  for (const p of sem) resultado.set(p.id, candidatas(p, nomesPorPedido.get(p.id) ?? [], livres, casar));
  return resultado;
}
