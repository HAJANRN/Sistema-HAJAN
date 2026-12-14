/**
 * Notas do Drive por entrega, para o pedido que ainda não tem faturamento. Só liga pelo que é
 * exato: Inst. Filial do pedido e CNPJ do destinatário. Na dúvida, a entrega fica sem nota.
 */
const DIAS_DA_CARGA = 15;

const digitos = (texto) => String(texto ?? '').replace(/\D/g, '');
const instrucoesDe = (texto) => String(texto ?? '').replace(/\./g, '').match(/\d{4,}/g) ?? [];
/** Mesmo formato da coluna `casamento` das notas do Drive: "123456-1". */
export const casamentoDaNota = (numero, serie) =>
  digitos(serie) ? `${Number(digitos(numero))}-${Number(digitos(serie))}` : `${Number(digitos(numero))}`;

const nomeSimples = (texto) =>
  String(texto ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim();

const CODIGO_NO_FIM = /\((\d+)\)\s*$/;

/**
 * O código do cliente é exato: vem no lugar da cidade (caixaria) ou entre parênteses no fim do
 * nome. Sem código, vale o nome (com ou sem o apelido entre parênteses) na mesma cidade.
 */
function cnpjPorEntrega(cadastro) {
  const porCodigo = new Map();
  const porNome = new Map();
  for (const cliente of cadastro) {
    const cnpj = digitos(cliente.cnpj);
    if (cnpj.length !== 14) continue;
    if (cliente.codigo) porCodigo.set(String(cliente.codigo).trim(), cnpj);
    const nome = nomeSimples(String(cliente.nome ?? '').replace(CODIGO_NO_FIM, ''));
    if (nome) porNome.set(nome, [...(porNome.get(nome) ?? []), { cnpj, cidade: nomeSimples(cliente.cidade) }]);
  }
  return (entrega) => {
    const cidade = String(entrega.city ?? '').trim();
    const codigo = CODIGO_NO_FIM.exec(entrega.name ?? '')?.[1] ?? (/^\d+$/.test(cidade) ? cidade : null);
    if (codigo) return porCodigo.get(codigo) ?? null;
    const nome = String(entrega.name ?? '');
    const lojas = porNome.get(nomeSimples(nome)) ?? porNome.get(nomeSimples(nome.replace(/\([^)]*\)/g, ' '))) ?? [];
    const daCidade = lojas.filter((l) => !l.cidade || !cidade || l.cidade === nomeSimples(cidade));
    const cnpjs = new Set(daCidade.map((l) => l.cnpj));
    return cnpjs.size === 1 ? [...cnpjs][0] : null;
  };
}

/**
 * Venda a ordem sai em par: a venda (para quem comprou) e a remessa de número seguinte e mesmo
 * peso (para onde a carga vai). Vira uma nota só, com o número da venda, como no faturamento.
 */
function juntarVendaAOrdem(notas) {
  const porCasamento = new Map(notas.map((n) => [n.casamento, n]));
  const remessas = new Set();
  const lista = [];
  for (const nota of notas) {
    if (!/venda a ordem/i.test(nota.natureza ?? '')) continue;
    const seguinte = porCasamento.get(`${Number(digitos(nota.numero)) + 1}-${Number(digitos(nota.serie))}`);
    if (!seguinte || !/^remessa/i.test(seguinte.natureza ?? '') || seguinte.peso_liquido !== nota.peso_liquido || seguinte.inst_filial !== nota.inst_filial) continue;
    remessas.add(seguinte);
    lista.push({ nota, documentos: [digitos(seguinte.documento), digitos(nota.documento)] });
  }
  const juntadas = new Set(lista.map((item) => item.nota));
  for (const nota of notas) {
    if (!juntadas.has(nota) && !remessas.has(nota)) lista.push({ nota, documentos: [digitos(nota.documento)] });
  }
  return lista.sort((a, b) => Number(digitos(a.nota.numero)) - Number(digitos(b.nota.numero)));
}

const comoNotaDoFaturamento = (nota) => ({
  number: String(nota.numero),
  series: nota.serie == null ? null : String(nota.serie),
  date: String(nota.emissao ?? '').slice(0, 10) || null,
  client: nota.destinatario ?? '',
  city: nota.cidade ?? null,
  kg: nota.peso_liquido ?? null,
  value: nota.valor ?? 0,
  kind: /devolu/i.test(nota.natureza ?? '') ? 'devolucao' : 'venda',
});

const distancia = (entrega, kg) => Math.abs(entrega.weightKg - (kg ?? 0)) / Math.max(entrega.weightKg, kg ?? 0);

/**
 * pedidos: [{ id, number, shipDate, instrucao, entregas: [{ seq, name, city, weightKg }] }]
 * `faturadas`: casamentos ("123456-1") que já estão no faturamento de algum pedido.
 * Devolve Map id → Map seq → notas.
 */
export function notasDasEntregas(pedidos, notas, cadastro, faturadas = new Set()) {
  const cnpjDe = cnpjPorEntrega(cadastro);
  const porInstrucao = new Map();
  for (const pedido of pedidos) {
    for (const instrucao of instrucoesDe(pedido.instrucao)) {
      // em PÇS a nota às vezes traz o número do pedido colado na frente da instrução
      for (const chave of [instrucao, `${digitos(pedido.number)}${instrucao}`]) {
        porInstrucao.set(chave, [...(porInstrucao.get(chave) ?? []), pedido]);
      }
    }
  }
  const resultado = new Map();
  for (const { nota, documentos } of juntarVendaAOrdem(notas)) {
    if (faturadas.has(nota.casamento)) continue;
    const emissao = Date.parse(String(nota.emissao ?? '').slice(0, 10));
    const daCarga = (porInstrucao.get(digitos(nota.inst_filial)) ?? []).filter(
      (p) => Math.abs(emissao - Date.parse(String(p.shipDate ?? ''))) <= DIAS_DA_CARGA * 864e5,
    );
    let achados = [];
    for (const documento of documentos) {
      achados = daCarga
        .map((pedido) => ({ pedido, entregas: pedido.entregas.filter((e) => documento && cnpjDe(e) === documento) }))
        .filter((item) => item.entregas.length);
      if (achados.length) break;
    }
    // instrução dividida e o mesmo cliente nos dois pedidos: não há como saber de qual é
    if (achados.length !== 1) continue;
    const [{ pedido, entregas }] = achados;
    const porEntrega = resultado.get(pedido.id) ?? new Map();
    // o mesmo cliente em várias entregas: com peso, a mais próxima; sem peso, todas
    const destinos = entregas.every((e) => e.weightKg > 0)
      ? [[...entregas].sort((a, b) => distancia(a, nota.peso_liquido) - distancia(b, nota.peso_liquido))[0]]
      : entregas;
    for (const destino of destinos) {
      porEntrega.set(destino.seq, [...(porEntrega.get(destino.seq) ?? []), comoNotaDoFaturamento(nota)]);
    }
    resultado.set(pedido.id, porEntrega);
  }
  return resultado;
}
