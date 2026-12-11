/**
 * Liga pedidos às notas fiscais do Drive quando o faturamento do ERP ainda não chegou.
 * Uma Inst. Filial vira candidata de um pedido quando TODOS os clientes das notas dela
 * estão no pedido e a emissão fica perto do embarque/entrega. Empate entre pedidos
 * diferentes não liga nada: melhor deixar vazio do que gravar a instrução errada.
 */
const JANELA_DIAS = 3;
const DIA_MS = 86_400_000;

const soDigitos = (t) => String(t ?? '').replace(/\D/g, '');
const formatarInstrucao = (d) => String(Number(d)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
const normalizarPlaca = (p) => String(p ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');

function distanciaDias(emissao, pedido) {
  const e = Date.parse(String(emissao).slice(0, 10));
  const datas = [pedido.ship_date, pedido.delivery_date].map((d) => Date.parse(String(d ?? '').slice(0, 10))).filter(Number.isFinite);
  if (!Number.isFinite(e) || !datas.length) return Infinity;
  return Math.min(...datas.map((d) => Math.abs(d - e) / DIA_MS));
}

function agruparNotas(notas) {
  const grupos = new Map();
  for (const n of notas) {
    const inst = soDigitos(n.inst_filial);
    if (!inst || !n.destinatario) continue;
    const g = grupos.get(inst) ?? { inst, clientes: new Set(), emissao: null, placas: new Set() };
    g.clientes.add(String(n.destinatario).trim());
    if (n.emissao && (!g.emissao || n.emissao < g.emissao)) g.emissao = n.emissao;
    const placa = normalizarPlaca(n.placa_veiculo);
    if (placa) g.placas.add(placa);
    grupos.set(inst, g);
  }
  return grupos;
}

// O número se repete entre séries e unidades; só as revisões (mesmo tipo e unidade) são o mesmo pedido.
const chaveDoPedido = (p) => `${p.type}|${p.number}|${p.route}`;

/**
 * Placas das notas de cada Inst. Filial, para o pedido que já tem a instrução anotada (à mão ou
 * confirmada pela sugestão): a instrução vale mesmo quando as notas trazem cliente a mais.
 * @returns {Map<string, string>} dígitos da instrução (sem zeros à esquerda) -> placas.
 */
export function placasPorInstrucao(notas) {
  const mapa = new Map();
  for (const [inst, grupo] of agruparNotas(notas)) {
    if (grupo.placas.size) mapa.set(String(Number(inst)), [...grupo.placas].join(' / '));
  }
  return mapa;
}

/** Placas da instrução anotada num pedido, ou null. */
export function placasDaInstrucaoAnotada(mapa, instrucao) {
  const digitos = soDigitos(instrucao);
  return digitos ? (mapa.get(String(Number(digitos))) ?? null) : null;
}

/** Melhor pedido para uma instrução, ou null se não houver ou empatar. */
function melhorPedido(grupo, pedidos, nomesPorPedido, casar) {
  const clientes = [...grupo.clientes];
  const porPedido = new Map();
  for (const p of pedidos) {
    const dias = distanciaDias(grupo.emissao, p);
    if (dias > JANELA_DIAS) continue;
    if (casar(clientes, nomesPorPedido.get(p.id) ?? []).length !== clientes.length) continue;
    const chave = chaveDoPedido(p);
    porPedido.set(chave, Math.min(porPedido.get(chave) ?? Infinity, dias));
  }
  const ordenados = [...porPedido].sort((a, b) => a[1] - b[1]);
  if (!ordenados.length || (ordenados[1] && ordenados[1][1] === ordenados[0][1])) return null;
  return ordenados[0][0];
}

/**
 * @returns {Map<string, {instrucao: string, placas: string|null}>} por id do pedido.
 * `casar(nomes, pool)` devolve os nomes encontrados no pool (mesma regra do resto do sistema).
 * `usadas` são as instruções que o faturamento já deu a algum pedido.
 */
export function instrucoesPelasNotas(pedidos, nomesPorPedido, notas, casar, usadas = new Set()) {
  const ocupadas = new Set([...usadas].map((u) => Number(soDigitos(u))));
  const escolhas = new Map(); // chave do pedido -> grupos candidatos
  for (const grupo of agruparNotas(notas).values()) {
    if (ocupadas.has(Number(grupo.inst))) continue;
    const chave = melhorPedido(grupo, pedidos, nomesPorPedido, casar);
    if (chave == null) continue;
    escolhas.set(chave, [...(escolhas.get(chave) ?? []), grupo]);
  }
  const resultado = new Map();
  for (const p of pedidos) {
    const grupos = escolhas.get(chaveDoPedido(p));
    if (grupos?.length !== 1) continue; // duas instruções para o mesmo pedido: ambíguo
    const [g] = grupos;
    resultado.set(p.id, { instrucao: formatarInstrucao(g.inst), placas: g.placas.size ? [...g.placas].join(' / ') : null });
  }
  return resultado;
}
