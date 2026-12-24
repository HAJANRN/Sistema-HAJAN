/**
 * Montagem do pedido HAJAN a partir dos pedidos JBS lidos do PDF (porte da parte do
 * `app.py` do Emissor Local: importação do relatório "Pedido Comercial" e instruções
 * fechadas). Funções puras: o cadastro e os pedidos já emitidos chegam por parâmetro.
 *
 * cadastro = { clientes: [{codigo, nome, prazo}], produtos: [{codigo, descricao, unidade,
 * peso, categoria}], unidades: [{sigla, nome, rotulo}] }
 */
import { clienteFinalEsc } from './emissorRegras.js';
import { categoriaDoClone } from './emissorIdentidade.js';
import { entregasDaInstrucao } from './entregasDaInstrucao.js';
import { agruparPedidos, ordemEscala, prazoTexto } from '../parsers/pedidoJbs.js';

export const REPRESENTANTE_HAJAN = '1677169';
export const ESC_PADRAO = 'ESC JBS - Kassius (0)';

// Unidade do PDF JBS -> unidade do cadastro de produtos.
const UNIDADES_JBS = { KG: 'kg', PC: 'pç', PCS: 'pç', CX: 'cx', CXS: 'cx' };
const SERIES = ['CXS', 'PÇS', 'CHQ', 'SPG'];
const CATEGORIAS_CAIXARIA = ['CHQ', 'CXS', 'SPG'];

export function categoriaPermitidaCaixaria(categoria) {
  const categorias = String(categoria ?? '')
    .split('-')
    .map((item) => item.trim().toUpperCase())
    .filter(Boolean);
  return categorias.length > 0 && categorias.every((item) => CATEGORIAS_CAIXARIA.includes(item));
}

export function inferirProdutoJbs(item, categoriaConhecida = '') {
  const codigo = String(item.codigo ?? '').trim();
  if (!codigo) return { produto: null, motivo: 'código não identificável' };

  const descricao = String(item.descricao ?? '').trim();
  const descricaoBusca = normalizarBusca(descricao);
  const categoriasConhecidas = String(categoriaConhecida)
    .split('-')
    .map((categoria) => categoria.trim().toUpperCase())
    .filter(Boolean);
  const categoria =
    /jerked beef|charque/.test(descricaoBusca)
      ? 'CHQ'
      : /\bspg\b/.test(descricaoBusca)
        ? 'SPG'
        : categoriasConhecidas.length === 1 && categoriaPermitidaCaixaria(categoriasConhecidas[0])
          ? categoriasConhecidas[0]
          : '';
  if (!categoria) return { produto: null, motivo: 'categoria não identificável' };

  const unidadeJbs = String(item.un ?? '').trim().toUpperCase();
  const unidade = Object.hasOwn(UNIDADES_JBS, unidadeJbs) ? UNIDADES_JBS[unidadeJbs] : '';
  if (!unidade) return { produto: null, motivo: `unidade ${unidadeJbs || 'vazia'} não identificável` };

  let peso = unidade === 'kg' ? 1 : null;
  const embalagem = /(\d+)\s*[x×]\s*(\d+(?:[.,]\d+)?)\s*(kg|g)\b/i.exec(descricao);
  if (peso === null && embalagem) {
    const quantidade = Number(embalagem[1]);
    const conteudo = Number(embalagem[2].replace(',', '.'));
    peso = quantidade * conteudo * (embalagem[3].toLowerCase() === 'g' ? 0.001 : 1);
  }
  if (!peso || !Number.isFinite(peso) || peso > 10000) {
    return { produto: null, motivo: 'peso por unidade não identificável ou fora do limite' };
  }

  return {
    produto: {
      codigo,
      descricao,
      categoria,
      unidade,
      peso_padrao: peso,
      ...(categoria === 'CHQ' ? { estado_fisico: 'CHARQUE' } : {}),
      ...(/friboi/.test(descricaoBusca) ? { linha_marca: 'FRIBOI' } : {}),
    },
    motivo: '',
  };
}

/** Como o normalizar_busca do Python: sem acento, espaços simples, minúsculo. */
export function normalizarBusca(valor) {
  return String(valor ?? '')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/** round() do Python (empate vai para o par). */
function arredondarPar(valor) {
  const piso = Math.floor(valor);
  const resto = valor - piso;
  if (Math.abs(resto - 0.5) < 1e-9) return piso % 2 === 0 ? piso : piso + 1;
  return Math.round(valor);
}

const unicos = (lista) => [...new Set(lista)];

/** Placas citadas num texto, sem hífen: "abc-1d23 / XYZ0A11" vira duas. */
export const placasDe = (texto) =>
  (String(texto ?? '').toUpperCase().match(/[A-Z]{3}-?\d[A-Z0-9]\d{2}/g) ?? []).map((p) => p.replace('-', ''));
export const nome = (texto) => String(texto ?? '').replace(/\s+/g, ' ').trim().toUpperCase();

export function clienteJbs(cadastro, codigo, nome) {
  const alvo = String(codigo ?? '').trim();
  if (alvo) {
    const achado = cadastro.clientes.find((c) => String(c.codigo) === alvo);
    if (achado) return { cliente: achado.nome, achou: true };
  }
  return { cliente: alvo ? `${nome} (${alvo})` : nome, achou: false };
}

/** Produto do catálogo pelo código e unidade (PC usa o código negativo). */
export function produtoJbs(cadastro, codigo, unidadeJbs) {
  const alvo = String(codigo ?? '').trim();
  const unidade = UNIDADES_JBS[String(unidadeJbs ?? '').toUpperCase()] ?? '';
  const candidatos = cadastro.produtos.filter((p) => p.codigo === alvo || p.codigo === `-${alvo}`);
  const mesmaUnidade = candidatos.find((p) => normalizarBusca(p.unidade) === normalizarBusca(unidade));
  if (mesmaUnidade) return mesmaUnidade;
  const positivos = candidatos.filter((p) => p.codigo === alvo);
  return (positivos.length ? positivos : candidatos)[0] ?? null;
}

const prazoDoCliente = (cadastro, nome) => cadastro.clientes.find((c) => c.nome === nome)?.prazo ?? '';

/** Pedido JBS (só os itens da carga, quando dada) → entrega do formulário + avisos. */
export function entregaDePedidoJbs(cadastro, pedido, carga = null) {
  const numero = pedido.numero;
  const avisos = [];
  const { cliente, achou } = clienteJbs(cadastro, pedido.terceiro_codigo, pedido.terceiro_nome);
  if (!achou) avisos.push(`${numero}: cliente ${cliente} não está no cadastro.`);
  let destino = '';
  if (pedido.operacao === 3) {
    const achado = clienteJbs(cadastro, pedido.logistica_codigo, pedido.logistica_nome);
    destino = achado.cliente;
    if (!achado.achou) avisos.push(`${numero}: destino ${destino} não está no cadastro.`);
  }
  if (normalizarBusca(pedido.situacao).includes('bloq')) {
    avisos.push(`${numero}: situação na JBS = ${pedido.situacao}.`);
  }

  const prazo = prazoTexto(pedido.prazo_dias) || prazoDoCliente(cadastro, cliente);
  const produtos = [];
  const itens = carga && Array.isArray(carga.itens) ? carga.itens : pedido.itens;
  for (const item of itens ?? []) {
    const doCatalogo = produtoJbs(cadastro, item.codigo, item.un);
    if (!doCatalogo) {
      avisos.push(`${numero}: produto ${item.codigo} - ${item.descricao} não está no cadastro.`);
      continue;
    }
    // Preço como veio da JBS: por kg nos itens em kg/peça e por caixa nos itens SPG (cx).
    const unidadeItem = UNIDADES_JBS[item.un] ?? item.un;
    // Produto em peça pedido em kg: a quantidade já é o peso (peso por unidade 1).
    const pecaEmKg = unidadeItem === 'kg' && normalizarBusca(doCatalogo.unidade) === 'pc';
    if (!pecaEmKg && normalizarBusca(doCatalogo.unidade) !== normalizarBusca(unidadeItem)) {
      avisos.push(
        `${numero}: produto ${item.codigo} veio em ${item.un} e o cadastro usa ${doCatalogo.unidade}; confira a quantidade.`,
      );
    }
    produtos.push({
      codigo: doCatalogo.codigo,
      descricao: doCatalogo.descricao,
      qtd: arredondarPar(Number(item.qtde) || 0),
      unidade: pecaEmKg ? 'kg' : doCatalogo.unidade || 'kg',
      peso: pecaEmKg ? 1 : Number(doCatalogo.peso) || 1,
      preco: Number(item.preco) || 0,
      prazo,
    });
  }
  if (!produtos.length) avisos.push(`${numero}: nenhum item foi reconhecido.`);

  const primeiraCarga = carga ?? pedido.cargas?.[0] ?? {};
  return {
    entrega: {
      cliente,
      destino,
      operacao: pedido.operacao === 3 ? 3 : 9,
      produtos,
      pedido_jbs: numero,
      inst_filial: primeiraCarga.inst_filial ?? '',
      instrucao: primeiraCarga.instrucao ?? '',
      transportadora: pedido.transportadora ?? '',
      placa: pedido.placa ?? '',
      motorista: pedido.motorista ?? '',
    },
    avisos,
  };
}

/** Rótulo da unidade de carregamento ("SIGLA - NOME") pela sigla do PDF. */
export function unidadeJbs(cadastro, sigla) {
  const alvo = String(sigla ?? '').trim().toUpperCase();
  return cadastro.unidades.find((u) => String(u.sigla ?? '').trim().toUpperCase() === alvo)?.rotulo ?? '';
}

const categoriaDe = (cadastro, codigo) =>
  String(cadastro.produtos.find((p) => p.codigo === codigo)?.categoria ?? '')
    .trim()
    .toUpperCase();

/** "CXS", "CXS-PÇS"... (sem produto conhecido: PÇS), como o rotulo_categorias do Python. */
export function rotuloCategorias(cadastro, entregas) {
  const presentes = new Set(
    entregas.flatMap((entrega) => (entrega.produtos ?? []).map((p) => categoriaDe(cadastro, p.codigo))),
  );
  return SERIES.filter((s) => presentes.has(s)).join('-') || 'PÇS';
}

/** Categorias do catálogo (CXS, PÇS, SPG...) dos itens de um pedido JBS. */
export function categoriasPedidoJbs(cadastro, pedido, carga = null) {
  const itens = carga && Array.isArray(carga.itens) ? carga.itens : pedido.itens;
  const categorias = new Set();
  for (const item of itens ?? []) {
    const produto = produtoJbs(cadastro, item.codigo, item.un);
    if (produto) categorias.add(String(produto.categoria ?? '').trim().toUpperCase());
  }
  return categorias;
}

/** Observações dos pedidos sem o nome do cliente (a JBS repete o nome como observação). */
function observacoesDe(pedidos) {
  const observacoes = [];
  for (const pedido of pedidos) {
    const nomes = new Set(
      ['razao_social', 'terceiro_nome', 'logistica_nome'].map((c) => normalizarBusca(pedido[c])),
    );
    for (const obs of pedido.observacoes ?? []) if (!nomes.has(normalizarBusca(obs))) observacoes.push(obs);
  }
  return unicos(observacoes.filter((o) => o.trim())).join('\n');
}

// --------------------------------------------------------------------------
// Situação do pedido HAJAN (já gerado?) para um grupo/instrução
// --------------------------------------------------------------------------

/**
 * emitidos = [{numero, sigla, embarque, entrega, pedidosJbs: Set, instFiliais: Set}]
 * tipo: "gerado" (ligado pelo pedido JBS ou Inst. Filial), "provavel" (mesma unidade e
 * datas, sem ligação direta) ou "pendente".
 */
export function statusPedidoHajan(instrucao, emitidos) {
  const numerosJbs = new Set((instrucao.pedidosJbs ?? []).filter(Boolean).map(String));
  const instFilial = String(instrucao.instFilial ?? '');
  const ligados = unicos(
    emitidos
      .filter(
        (e) =>
          [...e.pedidosJbs].some((n) => numerosJbs.has(n) && !deOutraCarga(e, n, instrucao)) ||
          (instFilial && e.instFiliais?.has(instFilial)),
      )
      .map((e) => e.numero),
  ).sort();
  if (ligados.length) return { tipo: 'gerado', numeros: ligados };
  const provaveis = unicos(
    emitidos
      .filter(
        (e) => e.sigla === instrucao.unidade && e.embarque === instrucao.embarque && e.entrega === instrucao.entrega,
      )
      .map((e) => e.numero),
  ).sort();
  if (provaveis.length) return { tipo: 'provavel', numeros: provaveis };
  return { tipo: 'pendente', numeros: [] };
}

/** Produtos de várias entregas somados por código: Map(codigo -> { descricao, qtd }). */
export function produtosSomados(entregas) {
  const soma = new Map();
  for (const entrega of entregas ?? []) {
    for (const p of entrega?.produtos ?? []) {
      const codigo = String(p?.codigo ?? '').trim();
      if (!codigo) continue;
      const atual = soma.get(codigo) ?? { descricao: String(p.descricao ?? '').trim(), qtd: 0 };
      soma.set(codigo, { descricao: atual.descricao || String(p.descricao ?? '').trim(), qtd: atual.qtd + (Number(p.qtd) || 0) });
    }
  }
  return soma;
}

/** Lê um payload de clone (deste sistema ou do Emissor Local) como pedido emitido. */
export function emitidoDoPayload(numero, payload, categoriasFallback = []) {
  const entregas = Array.isArray(payload?.entregas) ? payload.entregas : [];
  return {
    numero: String(payload?.numero || numero),
    categorias: new Set(categoriaDoClone(payload, categoriasFallback).split('-')),
    sigla: String(payload?.unidade ?? '').split(' - ')[0].trim().toUpperCase(),
    embarque: String(payload?.data_embarque ?? ''),
    entrega: String(payload?.data_entrega ?? ''),
    pedidosJbs: new Set(entregas.map((e) => e?.pedido_jbs).filter(Boolean).map(String)),
    instFiliais: new Set(entregas.map((e) => e?.inst_filial).filter(Boolean).map(String)),
    placas: new Set(entregas.flatMap((e) => placasDe(e?.placa))),
    transportadoras: new Set(entregas.map((e) => nome(e?.transportadora)).filter(Boolean)),
    motoristas: new Set(entregas.map((e) => nome(e?.motorista)).filter(Boolean)),
    porFilial: transportePorFilial(entregas),
    porPedido: transportePor(entregas, 'pedido_jbs'),
    produtos: produtosSomados(entregas),
    vinculos: entregas.map((e) => ({ inst_filial: String(e?.inst_filial ?? ''), pedido_jbs: String(e?.pedido_jbs ?? ''), produtos: e?.produtos ?? [] })),
  };
}

/** Carro, motorista e transportadora de cada Inst. Filial do pedido (um pedido pode ter mais de um carro). */
const transportePorFilial = (entregas) => transportePor(entregas, 'inst_filial');

const transporteVazio = () => ({ pedidosJbs: new Set(), filiais: new Set(), placas: new Set(), motoristas: new Set(), transportadoras: new Set() });

function transportePor(entregas, chave) {
  const mapa = new Map();
  for (const e of entregas) {
    const valor = String(e?.[chave] ?? '').trim();
    if (!valor) continue;
    if (!mapa.has(valor)) mapa.set(valor, transporteVazio());
    const item = mapa.get(valor);
    if (e?.inst_filial) item.filiais.add(String(e.inst_filial).trim());
    if (e?.pedido_jbs) item.pedidosJbs.add(String(e.pedido_jbs));
    for (const placa of placasDe(e?.placa)) item.placas.add(placa);
    if (nome(e?.motorista)) item.motoristas.add(nome(e.motorista));
    if (nome(e?.transportadora)) item.transportadoras.add(nome(e.transportadora));
  }
  return mapa;
}

/** A entrega deste pedido JBS no pedido feito é a de outra carga dele (outra Inst. Filial do relatório)? */
function deOutraCarga(e, numeroJbs, fonte) {
  const filiais = [...(e.porPedido?.get(numeroJbs)?.filiais ?? [])];
  const outras = (fonte.outrasCargas?.[numeroJbs] ?? []).map(String);
  return filiais.length > 0 && !filiais.includes(String(fonte.instFilial ?? '')) && filiais.every((f) => outras.includes(f));
}

/** Para cada pedido JBS do relatório, as Inst. Filial das outras cargas em que ele também está. */
function outrasCargasDe(pedidos, instFilial) {
  const outras = {};
  for (const pedido of pedidos) {
    const filiais = unicos((pedido.cargas ?? []).map((c) => c.inst_filial).filter((f) => f && f !== instFilial));
    if (filiais.length) outras[pedido.numero] = filiais;
  }
  return outras;
}

/** Junta as fontes (clonagem, resumo semanal) do mesmo pedido, por número e unidade. */
function juntarEmitidos(emitidos) {
  const juntos = new Map();
  for (const e of emitidos) {
    const chave = `${e.numero}|${e.sigla}`;
    if (!juntos.has(chave)) {
      juntos.set(chave, {
        numero: e.numero,
        sigla: e.sigla,
        pedidosJbs: new Set(),
        instFiliais: new Set(),
        placas: new Set(),
        transportadoras: new Set(),
        motoristas: new Set(),
        porFilial: new Map(),
        porPedido: new Map(),
        embarque: '',
        entrega: '',
        produtos: new Map(),
        vinculos: [],
      });
    }
    const item = juntos.get(chave);
    // datas e produtos vêm só de algumas fontes: vale a primeira que os trouxer
    item.embarque ||= e.embarque ?? '';
    item.entrega ||= e.entrega ?? '';
    if (item.produtos.size === 0 && e.produtos?.size) item.produtos = e.produtos;
    if (!item.vinculos.length && e.vinculos?.length) item.vinculos = e.vinculos;
    for (const campo of ['pedidosJbs', 'instFiliais', 'placas', 'transportadoras', 'motoristas']) {
      for (const valor of e[campo] ?? []) item[campo].add(valor);
    }
    for (const mapa of ['porFilial', 'porPedido']) {
      for (const [chaveDoMapa, dados] of e[mapa] ?? []) {
        if (!item[mapa].has(chaveDoMapa)) item[mapa].set(chaveDoMapa, transporteVazio());
        const destino = item[mapa].get(chaveDoMapa);
        for (const campo of Object.keys(destino)) for (const valor of dados[campo] ?? []) destino[campo].add(valor);
      }
    }
  }
  return [...juntos.values()];
}

const MAX_DETALHES = 3;
const TOLERANCIA_QTD = 0.001;
const qtdBr = (n) => String(Math.round(n * 1000) / 1000).replace('.', ',');
const rotuloProduto = (codigo, p) => [codigo, p?.descricao].filter(Boolean).join(' ');

/** Produtos incluídos, retirados e com quantidade diferente (só compara se os dois lados têm produtos). */
function mudancasDeProdutos(novos, antigos) {
  if (!novos?.size || !antigos?.size) return null;
  const detalhes = [];
  for (const [codigo, p] of novos) {
    const antes = antigos.get(codigo);
    if (!antes) detalhes.push(`incluído ${rotuloProduto(codigo, p)}`);
    else if (Math.abs(antes.qtd - p.qtd) > TOLERANCIA_QTD) detalhes.push(`quantidade de ${rotuloProduto(codigo, p)} de ${qtdBr(antes.qtd)} para ${qtdBr(p.qtd)}`);
  }
  for (const [codigo, p] of antigos) if (!novos.has(codigo)) detalhes.push(`retirado ${rotuloProduto(codigo, p)}`);
  if (!detalhes.length) return null;
  const resto = detalhes.length - MAX_DETALHES;
  return {
    texto: `produtos (${detalhes.slice(0, MAX_DETALHES).join('; ')}${resto > 0 ? `; e mais ${resto}` : ''})`,
    lista: detalhes,
  };
}

const semNenhumEmComum = (a, b) => a.length > 0 && b.size > 0 && !a.some((v) => b.has(v));
const listar = (itens) => [...itens].sort().join(', ');
/** Placa nova ou placa que saiu: o carro mudou, mesmo que uma das placas continue. */
const placasDiferentes = (novas, antigas) =>
  novas.length > 0 && antigas.size > 0 && (novas.some((v) => !antigas.has(v)) || [...antigas].some((v) => !novas.includes(v)));

/** Produtos da instrução nova: lista [{ codigo, descricao, qtd }] ou Map já somado. */
function produtosDaFonte(fonte) {
  if (fonte.produtos instanceof Map) return fonte.produtos;
  return produtosSomados([{ produtos: fonte.produtos ?? [] }]);
}

/** Inst. Filiais que o pedido `e` guardou para estes pedidos JBS (a instrução pode ter mudado de número). */
function filiaisDosPedidos(e, numerosJbs) {
  return [...(e.porFilial ?? [])].filter(([, dados]) => numerosJbs.some((n) => dados.pedidosJbs.has(n))).map(([filial]) => filial);
}

/** O que já foi feito para estas Inst. Filiais no pedido `e` (cai no pedido todo se as entregas não trazem a filial). */
function transporteDaFilial(e, filiais, numerosJbs = []) {
  const doPedido = { placas: e.placas, motoristas: e.motoristas ?? new Set(), transportadoras: e.transportadoras };
  // vale a entrega do próprio pedido JBS; a Inst. Filial só quando o pedido feito não o tem
  const dosPedidos = numerosJbs.map((n) => e.porPedido?.get(n)).filter(Boolean);
  const dados = dosPedidos.length ? dosPedidos : filiais.map((f) => e.porFilial?.get(f)).filter(Boolean);
  if (!dados.length) return doPedido;
  const juntar = (campo) => new Set(dados.flatMap((d) => [...d[campo]]));
  const [placas, motoristas, transportadoras] = ['placas', 'motoristas', 'transportadoras'].map(juntar);
  return {
    placas: placas.size ? placas : doPedido.placas,
    motoristas: motoristas.size ? motoristas : doPedido.motoristas,
    transportadoras: transportadoras.size ? transportadoras : doPedido.transportadoras,
  };
}

/** Entregas (pedidos JBS) da instrução que o pedido feito não tem; diz em que outro pedido já estão. */
function entregasQueFaltam(numerosJbs, e, todos) {
  if (!e.pedidosJbs.size) return null;
  const faltam = numerosJbs.filter((n) => !e.pedidosJbs.has(n));
  if (!faltam.length) return null;
  const partes = faltam.map((n) => {
    const outros = todos.filter((o) => o !== e && o.pedidosJbs.has(n)).map((o) => o.numero);
    return outros.length ? `pedido JBS ${n} (já está no pedido nº ${outros.join(', ')})` : `pedido JBS ${n}`;
  });
  return { texto: `entregas que faltam: ${partes.join('; ')}`, lista: partes };
}

/**
 * Mudanças em relação a pedidos já feitos para a mesma Inst. Filial, uma por pedido:
 * [{ numero, itens: [{ tipo, rotulo, antes, depois, lista, texto }] }]. `texto` é o trecho do aviso.
 * Tipos: local, carro, motorista, transportadora, entregas, embarque, entrega, produtos.
 */
export function alteracoesDoPedido(fonte, emitidos) {
  const instFilial = String(fonte.instFilial ?? '');
  if (!instFilial) return [];
  const numerosJbs = unicos((fonte.pedidosJbs ?? []).filter(Boolean).map(String));
  const unidade = nome(fonte.unidade);
  const placas = unicos((fonte.placas ?? []).flatMap(placasDe));
  const motoristas = unicos((fonte.motoristas ?? []).map(nome).filter(Boolean));
  const transportadoras = unicos((fonte.transportadoras ?? []).map(nome).filter(Boolean));
  const alteracoes = [];
  const todos = juntarEmitidos(emitidos);
  for (const e of todos) {
    const filialIgual = e.instFiliais.has(instFilial);
    const daqui = numerosJbs.filter((n) => !deOutraCarga(e, n, fonte));
    const peloPedido = daqui.some((n) => e.pedidosJbs.has(n));
    // a instrução pode ter mudado de número: o pedido JBS continua ligando a instrução ao pedido feito
    if (!filialIgual && !peloPedido) continue;
    // outra unidade com o mesmo nº de Inst. Filial é outro pedido, salvo se o pedido JBS ligar os dois
    if (e.sigla !== unidade && !peloPedido) continue;
    const itens = [];
    const troca = (tipo, rotulo, antes, depois, texto) => itens.push({ tipo, rotulo, antes, depois, texto });
    if (unidade && e.sigla && e.sigla !== unidade) {
      troca('local', 'Local de carregamento', e.sigla, unidade, `local de carregamento de ${e.sigla} para ${unidade}`);
    }
    const filiaisFeitas = filialIgual ? [instFilial] : filiaisDosPedidos(e, numerosJbs);
    if (!filialIgual) {
      const antes = filiaisFeitas.length ? filiaisFeitas : [...e.instFiliais];
      troca('instfilial', 'Inst. Filial', listar(antes), instFilial, `Inst. Filial de ${listar(antes)} para ${instFilial}`);
    }
    const feito = transporteDaFilial(e, filiaisFeitas, daqui);
    if (placas.length && feito.placas.size === 0) {
      troca('carro', 'Carro (placa)', '', listar(placas), `carro (placa informada: ${listar(placas)})`);
    } else if (placasDiferentes(placas, feito.placas)) {
      troca('carro', 'Carro (placa)', listar(feito.placas), listar(placas), `carro (placa ${listar(feito.placas)} → ${listar(placas)})`);
    }
    if (semNenhumEmComum(motoristas, feito.motoristas)) {
      troca('motorista', 'Motorista', listar(feito.motoristas), listar(motoristas), `motorista de ${listar(feito.motoristas)} para ${listar(motoristas)}`);
    }
    if (semNenhumEmComum(transportadoras, feito.transportadoras)) {
      troca('transportadora', 'Transportadora', listar(feito.transportadoras), listar(transportadoras), `transportadora de ${listar(feito.transportadoras)} para ${listar(transportadoras)}`);
    }
    const faltam = entregasQueFaltam(numerosJbs, e, todos);
    if (faltam) itens.push({ tipo: 'entregas', rotulo: 'Entregas que faltam', lista: faltam.lista, texto: faltam.texto });
    const datasPedidas = [['embarque', 'Data de embarque', 'data de embarque'], ['entrega', 'Data de entrega', 'data de entrega']];
    for (const [campo, rotulo, minusculo] of datasPedidas) {
      const nova = String(fonte[campo] ?? '').trim();
      if (nova && e[campo] && nova !== e[campo]) troca(campo, rotulo, e[campo], nova, `${minusculo} de ${e[campo]} para ${nova}`);
    }
    // datas e local são do pedido todo: se nem todas as entregas são desta instrução, mudar pede confirmação
    const ligadas = entregasDaInstrucao({ entregas: e.vinculos }, { instFilial, pedidosJbs: numerosJbs, outrasCargas: fonte.outrasCargas });
    const parcial = ligadas.size < e.vinculos.length;
    if (parcial) {
      for (const item of itens) if (['local', 'embarque', 'entrega'].includes(item.tipo)) item.pedidoTodo = true;
    }
    const parte = parcial && ligadas.size ? produtosSomados([{ produtos: [...ligadas].flatMap((v) => v.produtos) }]) : undefined;
    const produtos = mudancasDeProdutos(produtosDaFonte(fonte), parte ?? e.produtos);
    if (produtos) itens.push({ tipo: 'produtos', rotulo: 'Produtos', lista: produtos.lista, texto: produtos.texto });
    if (itens.length) alteracoes.push({ numero: e.numero, itens });
  }
  return alteracoes;
}

/**
 * Várias cargas do relatório no mesmo pedido HAJAN viram um aviso só, igual em todas elas: data que
 * bate com alguma das cargas não é mudança, e os produtos se comparam somando as cargas.
 */
function juntarAlteracoesPorPedido(grupos, emitidos) {
  const porNumero = new Map();
  for (const grupo of grupos) {
    if (grupo.status.tipo !== 'gerado') continue;
    for (const numero of grupo.status.numeros) porNumero.set(numero, [...(porNumero.get(numero) ?? []), grupo]);
  }
  const todos = juntarEmitidos(emitidos);
  for (const [numero, cargas] of porNumero) {
    if (cargas.length < 2) continue;
    const feitos = todos.filter((e) => e.numero === numero);
    const bate = { embarque: 'data_embarque', entrega: 'data_entrega' };
    const itens = new Map();
    const numerosDasCargas = new Set(cargas.flatMap((c) => c.entregas.map((x) => String(x.pedido_jbs))));
    const coberto = feitos.every((e) => (e.vinculos ?? []).every((v) => numerosDasCargas.has(v.pedido_jbs)));
    for (const grupo of cargas) {
      for (const item of grupo.status.alteracoes.filter((a) => a.numero === numero).flatMap((a) => a.itens)) {
        if (item.tipo === 'produtos') continue;
        if (bate[item.tipo] && cargas.some((c) => c[bate[item.tipo]] === item.antes)) continue;
        itens.set(JSON.stringify([item.tipo, item.antes, item.depois, item.lista]), { ...item, pedidoTodo: !coberto });
      }
    }
    const feito = feitos.find((e) => e.produtos.size)?.produtos;
    const produtos = mudancasDeProdutos(produtosSomados(cargas.flatMap((c) => c.entregas)), feito);
    if (produtos) itens.set('produtos', { tipo: 'produtos', rotulo: 'Produtos', lista: produtos.lista, texto: produtos.texto });
    const juntos = [...itens.values()];
    for (const grupo of cargas) {
      const outras = grupo.status.alteracoes.filter((a) => a.numero !== numero);
      grupo.status.alteracoes = juntos.length ? [...outras, { numero, itens: juntos }] : outras;
      grupo.status.mudancas = grupo.status.alteracoes.map(textoDaMudanca);
    }
  }
}

const textoDaMudanca = ({ numero, itens }) => `Pedido nº ${numero}: mudou ${itens.map((i) => i.texto).join(' e ')}. Atualize o pedido.`;

/**
 * Pedido com duas instruções e datas próprias: a data que é da outra instrução não é mudança. Sai do
 * aviso de atualização e vira informação (`datas`). `salvas`: instruções guardadas, com as datas de cada uma.
 */
export function separarDatas(status, instFilial, emitidos, salvas) {
  const todos = juntarEmitidos(emitidos);
  const datas = [];
  const alteracoes = [];
  for (const alteracao of status.alteracoes ?? []) {
    const e = todos.find((o) => o.numero === alteracao.numero && o.instFiliais.has(String(instFilial)));
    const outras = (salvas ?? []).filter((o) => String(o.instFilial) !== String(instFilial) && e?.instFiliais.has(String(o.instFilial)));
    const daOutra = (item) => item.pedidoTodo && outras.find((o) => o[item.tipo] === item.antes);
    const embarque = alteracao.itens.find((i) => i.tipo === 'embarque' && daOutra(i));
    if (embarque) {
      datas.push(`Pedido nº ${alteracao.numero} leva duas datas: Inst. ${daOutra(embarque).instFilial} embarca ${embarque.antes} · Inst. ${instFilial} embarca ${embarque.depois}`);
    }
    const itens = alteracao.itens.filter((i) => !(['embarque', 'entrega'].includes(i.tipo) && daOutra(i)));
    if (itens.length) alteracoes.push({ ...alteracao, itens });
  }
  return { ...status, alteracoes, mudancas: alteracoes.map(textoDaMudanca), ...(datas.length ? { datas } : {}) };
}

/** Um aviso em texto por pedido (o que o lote e o e-mail usam). */
export function mudancasDoPedido(fonte, emitidos) {
  return alteracoesDoPedido(fonte, emitidos).map(textoDaMudanca);
}

/** Próximo nº livre da série (CXS 3000–9999, PÇS 2000–2999, CHQ e SPG a partir de 1). */
export function proximoNumeroSerie(serie, numeros) {
  const faixa = {
    CXS: (n) => n >= 3000 && n < 10000,
    PÇS: (n) => n >= 2000 && n < 3000,
    CHQ: (n) => n >= 1,
    SPG: (n) => n >= 1,
  }[serie];
  const validos = numeros.filter((n) => Number.isInteger(n) && (!faixa || faixa(n)));
  if (!validos.length) {
    if (serie === 'CHQ') return '1';
    if (serie === 'SPG') return '001';
    return '';
  }
  const proximo = Math.max(...validos) + 1;
  return serie === 'SPG' ? String(proximo).padStart(3, '0') : String(proximo);
}

// --------------------------------------------------------------------------
// Prévia (tabela da tela)
// --------------------------------------------------------------------------

function pesoDaEntrega(entrega) {
  if (entrega.peso_manual != null) return Number(entrega.peso_manual) || 0;
  return entrega.produtos.reduce((soma, p) => soma + p.qtd * p.peso, 0);
}

function linhaPrevia(posicao, pedido, carga, entrega) {
  const final = clienteFinalEsc(entrega);
  return {
    ...(final ? { clienteFinal: final.nome, cidadeFinal: [final.cidade, final.uf].filter(Boolean).join(' - ') } : {}),
    entrega: String(posicao).padStart(2, '0'),
    escala: carga?.escala || '',
    pedidoJbs: pedido.numero,
    operacao: pedido.operacao,
    representante: pedido.representante_nome || '',
    cliente: entrega.cliente,
    destino: entrega.destino || '',
    itens:
      entrega.peso_manual != null
        ? 'peso bruto'
        : entrega.produtos.map((p) => `${p.qtd} ${p.unidade} ${p.descricao}`).join(', '),
    peso: pesoDaEntrega(entrega),
    valor: entrega.produtos.reduce((soma, p) => soma + p.qtd * p.peso * p.preco, 0),
    situacao: pedido.situacao || '',
  };
}

// --------------------------------------------------------------------------
// 1ª forma: relatório "Pedido Comercial" agrupado por embarque/entrega/unidade/Inst. Filial
// --------------------------------------------------------------------------

export function montarGrupoJbs(cadastro, grupo) {
  const entregas = [];
  const avisos = [];
  const cargas = grupo.cargas ?? grupo.pedidos.map(() => null);
  grupo.pedidos.forEach((pedido, indice) => {
    const { entrega, avisos: avisosPedido } = entregaDePedidoJbs(cadastro, pedido, cargas[indice]);
    entregas.push(entrega);
    avisos.push(...avisosPedido);
  });
  const unidade = unidadeJbs(cadastro, grupo.unidade);
  if (!unidade) {
    avisos.push(`Unidade ${grupo.unidade} não está no cadastro; escolha a unidade de carregamento manualmente.`);
  }
  return {
    unidade,
    sigla: grupo.unidade,
    instFilial: grupo.inst_filial,
    outrasCargas: outrasCargasDe(grupo.pedidos, grupo.inst_filial),
    data_embarque: grupo.data_embarque,
    data_entrega: grupo.data_entrega,
    observacao: observacoesDe(grupo.pedidos),
    categoria: rotuloCategorias(cadastro, entregas),
    entregas,
    avisos: unicos(avisos),
    linhas: grupo.pedidos.map((pedido, i) => linhaPrevia(i + 1, pedido, cargas[i], entregas[i])),
  };
}

const inteiroOuDecimal = (n) => Number(n).toLocaleString('pt-BR', { maximumFractionDigits: 3 });

/** Linhas do quadro que vai no pedido das instruções fechadas, na ordem da Escala. */
function linhasDaSolicitacao(cadastro, lista) {
  return [...lista]
    .sort(([, a], [, b]) => (Number(a?.escala) || 0) - (Number(b?.escala) || 0))
    .map(([pedido, carga], i) => {
      const { entrega } = entregaDePedidoJbs(cadastro, pedido, carga);
      const { escala, pedidoJbs, operacao, cliente, destino, peso, valor, situacao } = linhaPrevia(
        i + 1,
        pedido,
        carga,
        entrega,
      );
      // fora do cadastro não se sabe o peso: o item entra no quadro, marcado, mas não nas somas
      const fora = (carga?.itens ?? pedido.itens ?? []).filter((item) => !produtoJbs(cadastro, item.codigo, item.un));
      const itens = [
        ...entrega.produtos.map(
          (p) => `${inteiroOuDecimal(p.qtd)} ${p.unidade} ${String(p.codigo).replace(/^-/, '')} - ${p.descricao}`,
        ),
        ...fora.map((i) => `${inteiroOuDecimal(i.qtde)} ${i.un} ${i.codigo} - ${i.descricao} (fora do cadastro)`),
      ].join(', ');
      const foraDoCadastro = fora.map((i) => `${i.codigo} - ${i.descricao}`);
      return { escala, pedidoJbs, operacao, cliente, destino, itens, peso, valor, situacao, foraDoCadastro };
    });
}

/** Instruções do relatório com itens categorizados exclusivamente em CHQ, CXS ou SPG. */
export function instrucoesDoRelatorio(
  cadastro,
  pedidos,
  { operacoes = [3, 9], ignorarUnidades = ['MTZ'] } = {},
) {
  const instrucoes = new Map();
  for (const pedido of pedidos) {
    if (!operacoes.includes(pedido.operacao)) continue;
    for (const carga of pedido.cargas ?? []) {
      if (!(carga.instrucao || carga.inst_filial)) continue;
      if (ignorarUnidades.includes(carga.unidade)) continue;
      const categorias = categoriasPedidoJbs(cadastro, pedido, carga);
      if (!categorias.size || [...categorias].some((categoria) => !CATEGORIAS_CAIXARIA.includes(categoria))) continue;
      const chave = JSON.stringify([
        carga.unidade,
        carga.inst_filial,
        carga.instrucao,
        carga.dt_instrucao,
        carga.dt_embarque,
        carga.dt_entrega,
      ]);
      if (!instrucoes.has(chave)) instrucoes.set(chave, []);
      instrucoes.get(chave).push([pedido, carga]);
    }
  }
  const comparar = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  return [...instrucoes.entries()]
    .map(([chave, lista]) => [JSON.parse(chave), lista])
    .sort(([a], [b]) => comparar(a[0], b[0]) || comparar(a[1], b[1]))
    .map(([[unidade, instFilial, instrucao, dtInstrucao, embarque, entrega], lista]) => ({
      unidade,
      instFilial,
      instrucao,
      dtInstrucao,
      embarque,
      entrega,
      linhas: linhasDaSolicitacao(cadastro, lista),
      pedidosJbs: lista.map(([p]) => p.numero),
      pedidosTexto: lista
        .map(
          ([p, c]) =>
            `${p.numero} (${p.operacao})${categoriasPedidoJbs(cadastro, p, c).size ? '' : ' (item fora do cadastro)'}`,
        )
        .join(', '),
    }));
}

const pedidosDaInstrucao = (pedidos, inst) => {
  const numeros = new Set(inst.pedidosJbs.map(String));
  return pedidos.filter((p) => numeros.has(String(p.numero)));
};

/** Lê o relatório inteiro: grupos CHQ/CXS/SPG montados e pedidos ignorados. */
export function analisarRelatorio(cadastro, pedidos, emitidos) {
  const { grupos, ignorados } = agruparPedidos(pedidos);
  const situacao = (fonte) => ({
    ...statusPedidoHajan(fonte, emitidos),
    mudancas: mudancasDoPedido(fonte, emitidos),
    alteracoes: alteracoesDoPedido(fonte, emitidos),
  });
  const gruposCaixaria = [];
  const ignoradosPorCategoria = [];
  for (const grupo of grupos) {
    const montado = montarGrupoJbs(cadastro, grupo);
    const resultado = {
      ...montado,
      rotulo:
        `Embarque ${grupo.data_embarque} → entrega ${grupo.data_entrega} · ${grupo.unidade || '?'} · ` +
        `Inst. Filial ${grupo.inst_filial || 'sem inst.'} · ${grupo.pedidos.length} pedido(s)`,
      status: situacao({
        pedidosJbs: grupo.pedidos.map((p) => p.numero),
        instFilial: grupo.inst_filial,
        outrasCargas: montado.outrasCargas,
        unidade: grupo.unidade,
        embarque: grupo.data_embarque,
        entrega: grupo.data_entrega,
        placas: grupo.pedidos.map((p) => p.placa),
        motoristas: grupo.pedidos.map((p) => p.motorista),
        transportadoras: grupo.pedidos.map((p) => p.transportadora),
      }),
    };
    if (categoriaPermitidaCaixaria(resultado.categoria)) {
      gruposCaixaria.push(resultado);
    } else {
      for (const linha of resultado.linhas) {
        ignoradosPorCategoria.push({
          pedidoJbs: linha.pedidoJbs,
          operacao: linha.operacao,
          terceiro: linha.cliente,
          motivo: `Categoria ${resultado.categoria} fora da automação de caixaria (somente CHQ, CXS e SPG).`,
        });
      }
    }
  }
  juntarAlteracoesPorPedido(gruposCaixaria, emitidos);
  return {
    total: pedidos.length,
    grupos: gruposCaixaria,
    instrucoes: instrucoesDoRelatorio(cadastro, pedidos).map((inst) => ({
      ...inst,
      status: situacao({
        ...inst,
        outrasCargas: outrasCargasDe(pedidosDaInstrucao(pedidos, inst), inst.instFilial),
        placas: pedidosDaInstrucao(pedidos, inst).map((p) => p.placa),
        motoristas: pedidosDaInstrucao(pedidos, inst).map((p) => p.motorista),
        transportadoras: pedidosDaInstrucao(pedidos, inst).map((p) => p.transportadora),
      }),
    })),
    ignorados: [
      ...ignorados.map(([pedido, motivo]) => ({
        pedidoJbs: pedido.numero,
        operacao: pedido.operacao,
        terceiro: `${pedido.terceiro_codigo} ${pedido.terceiro_nome}`.trim(),
        motivo,
      })),
      ...ignoradosPorCategoria,
    ],
  };
}

// --------------------------------------------------------------------------
// 2ª forma: PDF de uma instrução fechada vira o pedido (ordem da Escala)
// --------------------------------------------------------------------------

/** Nome e código do cliente na JBS (Terceiro Logística, senão Terceiro). */
function nomeClienteJbs(pedido) {
  const nome = String(pedido.logistica_nome || pedido.terceiro_nome || pedido.razao_social || '')
    .replace(/\s+/g, ' ')
    .trim();
  const codigo = pedido.logistica_codigo || pedido.terceiro_codigo || '';
  return nome && codigo ? `${nome} (${codigo})` : nome;
}

/** Cliente ESC do cadastro para um representante de fora (ex.: "ESC JBS Natal - Rep Fulano"). */
export function clienteEscDoRepresentante(cadastro, nomeRepresentante) {
  const palavrasRep = new Set(normalizarBusca(nomeRepresentante).split(' ').filter(Boolean));
  let melhor = null;
  for (const { nome: opcao } of cadastro.clientes) {
    if (!opcao.toUpperCase().startsWith('ESC ')) continue;
    const nome = opcao.replace(/\s*\(\d+\)\s*$/, '');
    const achado = /\bRep\.?\s+(.+)$/i.exec(nome);
    if (!achado) continue;
    const palavrasEsc = normalizarBusca(achado[1]).split(' ').filter(Boolean);
    if (palavrasEsc.length && palavrasEsc.every((p) => palavrasRep.has(p))) {
      // Mais palavras em comum = correspondência mais específica.
      const tamanho = new Set(palavrasEsc).size;
      if (!melhor || tamanho > melhor[0]) melhor = [tamanho, opcao];
    }
  }
  return melhor ? melhor[1] : null;
}

/**
 * Monta o pedido HAJAN a partir dos pedidos do PDF de uma instrução fechada.
 * Entregas na ordem da Escala; pedidos de outros representantes viram entregas ESC só com
 * o peso bruto, como nos pedidos já emitidos. Sem instrução no PDF devolve null.
 */
/** Instruções (instrução + Inst. Filial) de um PDF, uma vez cada, na ordem em que aparecem. */
export function instrucoesDoPdf(pedidos) {
  const vistas = new Map();
  for (const pedido of pedidos) {
    for (const carga of pedido.cargas ?? []) {
      if (!carga.instrucao) continue;
      const chave = JSON.stringify([carga.instrucao, carga.inst_filial]);
      if (!vistas.has(chave)) vistas.set(chave, { instrucao: carga.instrucao, instFilial: carga.inst_filial });
    }
  }
  return [...vistas.values()];
}

/** Um pedido montado por instrução do PDF (PDF com várias instruções vira vários quadros). */
export function montarTodasInstrucoes(cadastro, pedidos) {
  return instrucoesDoPdf(pedidos)
    .map((escolha) => montarPedidoInstrucao(cadastro, pedidos, escolha))
    .filter(Boolean);
}

/**
 * Monta o pedido de uma instrução do PDF. Sem `escolha`, usa a instrução mais frequente e avisa
 * das outras; com `escolha` ({ instrucao, instFilial }), monta essa (null se não está no PDF).
 */
export function montarPedidoInstrucao(cadastro, pedidos, escolha) {
  const avisos = [];
  const contagem = new Map();
  for (const pedido of pedidos) {
    for (const carga of pedido.cargas ?? []) {
      if (!carga.instrucao) continue;
      const chave = JSON.stringify([carga.instrucao, carga.inst_filial]);
      contagem.set(chave, (contagem.get(chave) ?? 0) + 1);
    }
  }
  if (!contagem.size) return null;
  let instrucao;
  let instFilial;
  if (escolha) {
    if (!contagem.has(JSON.stringify([escolha.instrucao, escolha.instFilial]))) return null;
    ({ instrucao, instFilial } = escolha);
  } else {
    let escolhida = null;
    for (const [chave, quantidade] of contagem) if (!escolhida || quantidade > escolhida[1]) escolhida = [chave, quantidade];
    [instrucao, instFilial] = JSON.parse(escolhida[0]);
    if (contagem.size > 1) {
      avisos.push(`O PDF tem mais de uma instrução; usei a ${instrucao} (Inst. Filial ${instFilial}).`);
    }
  }

  const daInstrucao = [];
  for (const pedido of pedidos) {
    const carga = (pedido.cargas ?? []).find((c) => c.instrucao === instrucao && c.inst_filial === instFilial);
    if (!carga) {
      // Com a instrução escolhida, pedido de outra instrução do mesmo PDF não é problema.
      const deOutra = escolha && (pedido.cargas ?? []).some((c) => c.instrucao);
      if (!deOutra) avisos.push(`Pedido JBS ${pedido.numero} não é desta instrução e ficou de fora.`);
      continue;
    }
    const repetidas = (pedido.cargas ?? []).filter((c) => c.instrucao === instrucao && c.inst_filial === instFilial);
    if (repetidas.length > 1) {
      avisos.push(`Pedido JBS ${pedido.numero} tem ${repetidas.length} cargas nesta instrução; só a primeira entrou. Confira os itens.`);
    }
    daInstrucao.push([pedido, carga]);
  }
  // Só a Escala ordena aqui (o sort do Python é estável: empate mantém a ordem do PDF).
  daInstrucao.sort(([, a], [, b]) => {
    const chave = (c) => {
      const valor = String(c.escala ?? '').trim();
      return /^\d+$/.test(valor) ? [0, Number(valor)] : [1, 0];
    };
    const [x, y] = [chave(a), chave(b)];
    return x[0] - y[0] || x[1] - y[1];
  });
  const escalas = daInstrucao.map(([, c]) => String(c.escala ?? '')).filter((e) => /^\d+$/.test(e)).map(Number);
  if (escalas.length) {
    const presentes = new Set(escalas);
    const faltando = [];
    for (let n = 1; n <= Math.max(...escalas); n += 1) if (!presentes.has(n)) faltando.push(n);
    if (faltando.length) {
      avisos.push(`Escala(s) ${faltando.join(', ')} não estão no PDF; confira se falta alguma entrega.`);
    }
  }

  const cargaBase = daInstrucao[0][1];
  const entregas = [];
  for (const [pedido, carga] of daInstrucao) {
    const transporte = {
      inst_filial: instFilial,
      instrucao: String(instrucao ?? '').trim(),
      transportadora: pedido.transportadora ?? '',
      placa: pedido.placa ?? '',
      motorista: pedido.motorista ?? '',
    };
    const nosso = pedido.representante_codigo === REPRESENTANTE_HAJAN;
    if (nosso && (pedido.operacao === 3 || pedido.operacao === 9)) {
      const { entrega, avisos: avisosPedido } = entregaDePedidoJbs(cadastro, pedido, carga);
      Object.assign(entrega, transporte);
      avisos.push(...avisosPedido);
      entregas.push(entrega);
      continue;
    }
    if (nosso) {
      avisos.push(
        `Pedido JBS ${pedido.numero} é nosso mas é Operação ${pedido.operacao}; entrou como ESC só com o peso.`,
      );
    }
    let esc = clienteEscDoRepresentante(cadastro, pedido.representante_nome);
    if (!esc) {
      esc = ESC_PADRAO;
      avisos.push(
        `Sem ESC no cadastro para o representante ${pedido.representante_nome || '?'} ` +
          `(pedido ${pedido.numero}); usei ${ESC_PADRAO}.`,
      );
    }
    // Peso bruto só da carga desta instrução (o pedido pode ter outras).
    const peso = carga.peso_bruto || carga.peso_liquido || pedido.peso_bruto || pedido.peso_liquido || 0;
    entregas.push({
      cliente: esc,
      destino: '',
      operacao: 9,
      produtos: [],
      peso_manual: Number(peso),
      pedido_jbs: pedido.numero,
      // Cliente real do outro representante (quem recebe a carga).
      cliente_jbs: nomeClienteJbs(pedido),
      // O cadastro do ESC só tem "CIDADE"; a cidade real vem da JBS.
      cidade: pedido.cidade ?? '',
      uf: pedido.uf ?? '',
      ...transporte,
    });
  }

  const unidade = unidadeJbs(cadastro, cargaBase.unidade);
  if (!unidade) {
    avisos.push(`Unidade ${cargaBase.unidade} não está no cadastro; escolha a unidade de carregamento manualmente.`);
  }
  const nossos = daInstrucao.map(([p]) => p).filter((p) => p.representante_codigo === REPRESENTANTE_HAJAN);
  return {
    instrucao,
    instFilial,
    outrasCargas: outrasCargasDe(daInstrucao.map(([p]) => p), instFilial),
    unidade,
    sigla: cargaBase.unidade,
    data_embarque: cargaBase.dt_embarque,
    data_entrega: cargaBase.dt_entrega,
    observacao: observacoesDe(nossos),
    categoria: rotuloCategorias(cadastro, entregas),
    entregas,
    avisos: unicos(avisos),
    linhas: daInstrucao.map(([pedido, carga], i) => linhaPrevia(i + 1, pedido, carga, entregas[i])),
  };
}

export function serieDoPedido(categoria) {
  return ['CXS', 'CHQ', 'SPG', 'PÇS'].includes(categoria) ? categoria : 'CXS';
}

export { ordemEscala };
