/**
 * Notas do Drive por entrega, para o pedido que ainda não tem faturamento. Só liga pelo que é
 * exato: Inst. Filial do pedido e CNPJ do destinatário. Na dúvida, a entrega fica sem nota.
 */
const DIAS_DA_CARGA = 15;
const DIFERENCA_MINIMA_DATA_EMBARQUE = 2 * 864e5;

const digitos = (texto) => String(texto ?? '').replace(/\D/g, '');
const instrucoesDe = (texto) => String(texto ?? '').replace(/\./g, '').match(/\d{4,}/g) ?? [];
/** Mesmo formato da coluna `casamento` das notas do Drive: "123456-1". */
export const casamentoDaNota = (numero, serie) =>
  digitos(serie) ? `${Number(digitos(numero))}-${Number(digitos(serie))}` : `${Number(digitos(numero))}`;

export function anotarDestinoDasNotasFaturadas(faturas, porEntrega) {
  const destinos = new Map();
  for (const [seq, notas] of porEntrega) {
    for (const nota of notas) {
      if (!digitos(nota.number)) continue;
      const casamento = casamentoDaNota(nota.number, nota.series);
      const atual = destinos.get(casamento);
      if (!destinos.has(casamento)) {
        destinos.set(casamento, { seq, nota });
      } else if (atual === null) {
        continue;
      } else if (atual.seq !== seq) {
        destinos.set(casamento, null);
      } else if (nota.remessas?.length) {
        atual.nota = { ...atual.nota, remessas: nota.remessas };
      }
    }
  }
  return faturas.map((fatura) => {
    const destino = destinos.get(casamentoDaNota(fatura.number, fatura.series));
    return destino
      ? { ...fatura, deliverySeq: destino.seq, ...(destino.nota.remessas ? { remessas: destino.nota.remessas } : {}) }
      : fatura;
  });
}

const nomeSimples = (texto) =>
  String(texto ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim();

const CODIGO_NO_FIM = /\((\d+)\)\s*$/;
const PARTES_SEM_IDENTIDADE = new Set([
  'AS', 'DA', 'DAS', 'DE', 'DO', 'DOS', 'E', 'LTDA', 'ME', 'EPP', 'EIRELI', 'SA',
  'FILIAL', 'MATRIZ',
]);

const tokensDoNome = (value) => {
  const tokens = nomeSimples(String(value ?? '').replace(/\([^)]*\)/g, ' '))
    .split(' ')
    .filter((token) => token && !PARTES_SEM_IDENTIDADE.has(token))
    .map((token) => ({
      COMERCIAL: 'COM',
      COMERCIO: 'COM',
      DISTRIBUIDORA: 'DIST',
      DISTRIBUIDOR: 'DIST',
      SUPERMERCADOS: 'SUPERMERCADO',
      COMPANHIA: 'CIA',
    })[token] ?? token);
  for (let index = 0; index < tokens.length;) {
    if (tokens[index].length !== 1) {
      index += 1;
      continue;
    }
    let end = index;
    while (end < tokens.length && tokens[end].length === 1) end += 1;
    if (end - index > 1) tokens.push(tokens.slice(index, end).join(''));
    index = end;
  }
  return [...new Set(tokens)];
};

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
    const nomeSemApelido = nome.replace(/\([^)]*\)/g, ' ');
    const lojas = porNome.get(nomeSimples(nomeSemApelido))
      ?? porNome.get(nomeSimples(nome))
      ?? [];
    const daCidade = lojas.filter((l) => !l.cidade || !cidade || l.cidade === nomeSimples(cidade));
    const cnpjs = new Set(daCidade.map((l) => l.cnpj));
    return cnpjs.size === 1 ? [...cnpjs][0] : null;
  };
}

function nomeDestinatarioCorresponde(destinatario, entrega, cidadeNota, cidadeEntrega) {
  const nome = tokensDoNome(destinatario);
  const destino = tokensDoNome(entrega);
  if (!nome.length || !destino.length) return 0;

  const cidadeDaNota = nomeSimples(cidadeNota);
  const cidadeDaEntrega = nomeSimples(cidadeEntrega);
  if (cidadeDaNota && cidadeDaEntrega && cidadeDaNota !== cidadeDaEntrega) return 0;

  const destinoSet = new Set(destino);
  const compartilhados = nome.filter((token) => destinoSet.has(token));
  if (compartilhados.length >= 2) {
    const cobertura = compartilhados.length / Math.min(nome.length, destino.length);
    if (cobertura >= 0.5) return cobertura;
  }

  // Mantém a correspondência por razão social curta, mas abaixo de um match com vários tokens.
  const primeiroNome = nome[0];
  const primeiroDestino = destino[0];
  if (
    primeiroNome &&
    primeiroDestino &&
    primeiroNome.length >= 4 &&
    primeiroNome === primeiroDestino
  ) {
    return 0.25;
  }
  return 0;
}

function desempatarPorDataEmbarque(achados, emissao) {
  if (achados.length < 2 || !Number.isFinite(emissao)) return achados;
  const comDatas = achados.map((item) => ({
    item,
    diferenca: Math.abs(
      emissao - Date.parse(String(item.pedido.shipDate ?? '').slice(0, 10)),
    ),
  }));
  if (comDatas.some(({ diferenca }) => !Number.isFinite(diferenca))) return achados;
  comDatas.sort((a, b) => a.diferenca - b.diferenca);
  if (comDatas[1].diferenca - comDatas[0].diferenca < DIFERENCA_MINIMA_DATA_EMBARQUE) return achados;
  return [comDatas[0].item];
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
    lista.push({ nota, remessa: seguinte, documentos: [digitos(seguinte.documento), digitos(nota.documento)] });
  }
  const juntadas = new Set(lista.map((item) => item.nota));
  for (const nota of notas) {
    if (!juntadas.has(nota) && !remessas.has(nota)) lista.push({ nota, documentos: [digitos(nota.documento)] });
  }
  return lista.sort((a, b) => Number(digitos(a.nota.numero)) - Number(digitos(b.nota.numero)));
}

const ehDevolucao = (nota) => /devolu/i.test(nota.natureza ?? '');
/** Mercadoria adquirida de terceiros (a venda a ordem tem a palavra "ordem" e é venda comum). */
const ehRevenda = (nota) => /merc.*(adq|terceiros)/i.test(nota.natureza ?? '') && !/ordem/i.test(nota.natureza ?? '');
const tipoDaNota = (nota) => (ehDevolucao(nota) ? 'devolucao' : ehRevenda(nota) ? 'revenda' : 'venda');

/** Itens gravados na nota do Drive (JSON [{codigo, quantidade}]) no formato do faturamento ({code, kg}). */
function itensDoBanco(valor) {
  let lista = valor;
  if (typeof valor === 'string') {
    try {
      lista = JSON.parse(valor);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(lista)) return [];
  return lista
    .map((item) => ({ code: String(item?.codigo ?? '').trim(), kg: Number(item?.quantidade) }))
    .filter((item) => item.code && item.kg > 0);
}

export const comoNotaDoFaturamento = (nota) => ({
  number: String(nota.numero),
  series: nota.serie == null ? null : String(nota.serie),
  date: String(nota.emissao ?? '').slice(0, 10) || null,
  client: nota.destinatario ?? '',
  city: nota.cidade ?? null,
  kg: nota.peso_liquido ?? null,
  value: nota.valor ?? 0,
  kind: tipoDaNota(nota),
  items: itensDoBanco(nota.itens),
});

const FOLGA_DE_PESO = 0.05;

/**
 * Notas de um cliente entre as linhas dele. Só divide quando cada nota bate com uma linha só e
 * nenhuma linha recebe duas; senão todas aparecem em todas: é o mesmo cliente, sem chute.
 */
function repartir(entregas, pares) {
  const linhas = pares.map(({ nota }) =>
    entregas.filter((e) => e.weightKg > 0 && Math.abs(e.weightKg - nota.peso_liquido) <= e.weightKg * FOLGA_DE_PESO),
  );
  const exato =
    linhas.every((l) => l.length === 1) && new Set(linhas.map((l) => l[0]?.seq)).size === linhas.length;
  return entregas.map((e) => [e.seq, exato ? pares.filter((_, i) => linhas[i][0] === e) : pares]);
}

/**
 * Nota reemitida sem o cancelamento chegar ao Drive: mesma instrução, peso e valor para o mesmo
 * cliente. O faturamento nunca lança as duas; lança a mais recente, e só ela aparece.
 */
function semReemitidas(pares) {
  // a devolução repete peso e valor da venda e não a substitui
  const chave = ({ nota }) => `${ehDevolucao(nota)}|${nota.inst_filial}|${nota.peso_liquido}|${nota.valor}`;
  const quando = ({ nota }) => Date.parse(nota.emissao ?? '') || 0;
  const ultima = new Map();
  for (const par of pares) {
    const atual = ultima.get(chave(par));
    // as notas chegam em ordem de número: no empate de horário fica a de número maior
    if (!atual || quando(par) >= quando(atual)) ultima.set(chave(par), par);
  }
  return pares.filter((par) => ultima.get(chave(par)) === par);
}

/**
 * Operação 3: a venda sai para outro cliente (o centro de distribuição) e a carga vai para a loja.
 * Marca em cada entrega o código de quem é faturado, lido do pedido emitido.
 */
export function marcarFaturados(entregas, clone) {
  const nomeDaLoja = (texto) => nomeSimples(String(texto ?? '').replace(/\([^)]*\)/g, ' '));
  const faturadoDe = new Map();
  for (const emitida of clone?.entregas ?? []) {
    const codigo = CODIGO_NO_FIM.exec(emitida.cliente ?? '')?.[1];
    if (Number(emitida.operacao) !== 3 || !codigo || !emitida.destino) continue;
    faturadoDe.set(nomeDaLoja(emitida.destino), codigo);
  }
  return entregas.map((entrega) => {
    const faturado = faturadoDe.get(nomeDaLoja(entrega.name));
    return faturado ? { ...entrega, faturado } : entrega;
  });
}

/**
 * Venda sem a remessa: a nota que só bate com uma loja pelo peso fica nela; as que sobram aparecem
 * em todas as lojas que sobraram, porque não dá para saber qual é de qual.
 */
function repartirFaturadas(entregas, pares) {
  const cabe = (e, { nota }) => e.weightKg > 0 && Math.abs(e.weightKg - nota.peso_liquido) <= e.weightKg * FOLGA_DE_PESO;
  const certas = new Map();
  for (const par of pares) {
    const linhas = entregas.filter((e) => cabe(e, par));
    if (linhas.length === 1 && pares.filter((outro) => cabe(linhas[0], outro)).length === 1) certas.set(linhas[0], par);
  }
  const usadas = new Set(certas.values());
  const soltas = pares.filter((par) => !usadas.has(par));
  return entregas.map((e) => [e.seq, certas.has(e) ? [certas.get(e)] : soltas]);
}

/**
 * pedidos: [{ id, number, shipDate, instrucao, entregas: [{ seq, name, city, weightKg }] }]
 * `faturadas`: casamentos ("123456-1") que já estão no faturamento de algum pedido.
 * Devolve Map id → Map seq → notas.
 */
export function notasDasEntregas(pedidos, notas, cadastro, faturadas = new Set()) {
  const cnpjDe = cnpjPorEntrega(cadastro);
  const cnpjDoCodigo = new Map(cadastro.map((c) => [String(c.codigo ?? '').trim(), digitos(c.cnpj)]));
  const porInstrucao = new Map();
  for (const pedido of pedidos) {
    for (const instrucao of instrucoesDe(pedido.instrucao)) {
      // em PÇS a nota às vezes traz o número do pedido colado na frente da instrução
      for (const chave of [instrucao, `${digitos(pedido.number)}${instrucao}`]) {
        porInstrucao.set(chave, [...(porInstrucao.get(chave) ?? []), pedido]);
      }
    }
  }
  // pedido + linhas do cliente → as notas dele; a divisão só se decide com todas juntas
  const doCliente = new Map();
  for (const par of juntarVendaAOrdem(notas)) {
    const { nota, documentos } = par;
    const emissao = Date.parse(String(nota.emissao ?? '').slice(0, 10));
    const daCarga = (porInstrucao.get(digitos(nota.inst_filial)) ?? []).filter(
      (p) => Math.abs(emissao - Date.parse(String(p.shipDate ?? ''))) <= DIAS_DA_CARGA * 864e5,
    );
    let achados = [];
    for (const documento of documentos) {
      achados = daCarga
        .map((pedido) => {
          const pontuadas = pedido.entregas.map((entrega) => ({
            entrega,
            pontuacao:
              (documento && cnpjDe(entrega) === documento ? 2 : 0) ||
              nomeDestinatarioCorresponde(
                nota.destinatario,
                entrega.name,
                nota.cidade,
                entrega.city,
              ),
          }));
          const melhor = Math.max(0, ...pontuadas.map(({ pontuacao }) => pontuacao));
          return {
            pedido,
            entregas: melhor
              ? pontuadas
                  .filter(({ pontuacao }) => pontuacao === melhor)
                  .map(({ entrega }) => entrega)
              : [],
          };
        })
        .filter((item) => item.entregas.length);
      if (achados.length) break;
    }
    // venda a ordem ainda sem remessa: vale o cliente em que o pedido fatura cada loja
    let porFaturamento = false;
    if (!achados.length && !par.remessa && /venda a ordem/i.test(nota.natureza ?? '')) {
      achados = daCarga
        .map((pedido) => ({
          pedido,
          entregas: pedido.entregas.filter((e) => e.faturado && documentos.includes(cnpjDoCodigo.get(e.faturado))),
        }))
        .filter((item) => item.entregas.length);
      porFaturamento = achados.length > 0;
    }
    achados = desempatarPorDataEmbarque(achados, emissao);
    // Instrução repetida e mesmo cliente: só decide pela data de embarque quando a diferença é clara.
    if (achados.length !== 1) continue;
    const [{ pedido, entregas }] = achados;
    const chave = `${porFaturamento}|${pedido.id}|${entregas.map((e) => e.seq).join()}`;
    const grupo = doCliente.get(chave) ?? { pedido, entregas, porFaturamento, pares: [] };
    grupo.pares.push(par);
    doCliente.set(chave, grupo);
  }
  const resultado = new Map();
  for (const { pedido, entregas, porFaturamento, pares: doGrupo } of doCliente.values()) {
    // só depois de achar a reemissão: senão a nota substituída voltaria como se valesse
    const validas = semReemitidas(doGrupo).filter(({ nota }) => !faturadas.has(nota.casamento));
    if (!validas.length) continue;
    const porEntrega = resultado.get(pedido.id) ?? new Map();
    for (const [seq, lista] of (porFaturamento ? repartirFaturadas : repartir)(entregas, validas)) {
      if (lista.length) {
        const notasDaLinha = lista.map(({ nota, remessa }) => {
          const venda = comoNotaDoFaturamento(nota);
          if (remessa) {
            venda.remessas = [{
              number: String(remessa.numero),
              series: remessa.serie == null ? null : String(remessa.serie),
            }];
          }
          return venda;
        });
        porEntrega.set(seq, [...(porEntrega.get(seq) ?? []), ...notasDaLinha]);
      }
    }
    resultado.set(pedido.id, porEntrega);
  }
  ligarDevolucoes(resultado, notas, faturadas);
  return resultado;
}

const PESO_IGUAL = 0.01;

/**
 * A devolução leva a Inst. Filial dela, não a da venda: liga pela venda devolvida, que tem o mesmo
 * peso. Só liga quando todas as vendas desse peso estão na mesma entrega (ou, entre vários
 * pedidos, só uma é do mesmo cliente); na dúvida a devolução fica sem pedido.
 */
function ligarDevolucoes(resultado, notas, faturadas) {
  const jaLigadas = new Set();
  const vendas = [];
  for (const [pedidoId, porEntrega] of resultado) {
    for (const [seq, lista] of porEntrega) {
      for (const nota of lista) {
        jaLigadas.add(casamentoDaNota(nota.number, nota.series));
        if (nota.kind === 'venda' && nota.kg) vendas.push({ pedidoId, seq, nota });
      }
    }
  }
  for (const devolucao of notas.filter(ehDevolucao)) {
    if (!devolucao.peso_liquido || faturadas.has(devolucao.casamento) || jaLigadas.has(casamentoDaNota(devolucao.numero, devolucao.serie))) continue;
    let candidatas = vendas.filter(({ nota }) => Math.abs(nota.kg - devolucao.peso_liquido) <= PESO_IGUAL);
    if (new Set(candidatas.map((c) => `${c.pedidoId}|${c.seq}`)).size > 1) {
      candidatas = candidatas.filter(({ nota }) => nomeSimples(nota.client) === nomeSimples(devolucao.destinatario));
    }
    const lugares = new Set(candidatas.map((c) => `${c.pedidoId}|${c.seq}`));
    if (lugares.size !== 1) continue;
    const { pedidoId, seq } = candidatas[0];
    const porEntrega = resultado.get(pedidoId);
    porEntrega.set(seq, [...porEntrega.get(seq), comoNotaDoFaturamento(devolucao)]);
  }
}
