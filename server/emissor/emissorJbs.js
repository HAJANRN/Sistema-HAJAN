/**
 * Importação de pedidos JBS no "Novo pedido" (porte da automação do Emissor Local):
 *
 * - POST /jbs/relatorio  PDF "Pedido Comercial": grupos prontos para o formulário, instruções
 *   CXS (guardadas na lista da 1ª etapa) e pedidos ignorados.
 * - GET  /jbs/instrucoes lista guardada, com a situação do pedido HAJAN de cada instrução.
 * - POST /jbs/instrucao  PDF de uma instrução fechada: o pedido montado pela Escala.
 *
 * O PDF vai no corpo (application/pdf). Nada é gerado aqui: a tela só carrega o formulário.
 */
import fsp from 'node:fs/promises';
import path from 'node:path';
import express from 'express';
import XLSX from 'xlsx';
import { ANOTACOES_CXS_DIR, CLONES_DIR, NUMERACAO_DIRS } from '../config.js';
import { gravar, ler, responderSemBanco } from './emissorBanco.js';
import { bancoCadastros, criar as criarCadastroProduto } from '../cadastros/cadastros.js';
import { conciliarCadastros } from '../cadastros/cadastroParaPedido.js';
import {
  analisarRelatorio,
  categoriaPermitidaCaixaria,
  categoriasPedidoJbs,
  emitidoDoPayload,
  inferirProdutoJbs,
  montarPedidoInstrucao,
  montarTodasInstrucoes,
  proximoNumeroSerie,
  produtoJbs,
  REPRESENTANTE_HAJAN,
  serieDoPedido,
  statusPedidoHajan,
  alteracoesDoPedido,
  separarDatas,
  mudancasDoPedido,
} from './emissorJbsMontagem.js';
import { dataBr } from './emissorRegras.js';
import { categoriaDoClone } from './emissorIdentidade.js';
import {
  pdfRecebido,
  recebidasPorInstrucao,
  recebidosComErro,
  sincronizarInstrucoesAgora,
  situacaoInstrucoesDrive,
} from '../email/driveInstrucoes.js';
import { extrairPedidos } from '../parsers/pedidoJbs.js';
import { gerarSolicitacaoPdf } from '../anomalias/solicitacaoPdf.js';

export const router = express.Router();

const LIMITE_PDF = 30 * 1_048_576;
const DIA = 86_400_000;
const lerPdf = express.raw({ type: 'application/pdf', limit: LIMITE_PDF });

const corpoPdf = (req, res, next) =>
  lerPdf(req, res, (erro) => {
    if (!erro) return next();
    if (erro.type === 'entity.too.large') return res.status(413).json({ error: 'envie um PDF de até 30 MB' });
    return res.status(400).json({ error: 'não consegui ler o PDF enviado' });
  });

function erro400(mensagem) {
  return Object.assign(new Error(mensagem), { status: 400 });
}

function responderErro(res, erro, mensagem) {
  if ([400, 404, 409].includes(erro?.status)) return res.status(erro.status).json({ error: erro.message });
  try {
    responderSemBanco(res, erro);
  } catch {
    console.error(`${mensagem}:`, erro);
    if (!res.headersSent) res.status(500).json({ error: mensagem });
  }
}

function pdfDoCorpo(req) {
  const corpo = req.body;
  if (!Buffer.isBuffer(corpo) || corpo.length === 0) throw erro400('envie o PDF no corpo da requisição');
  if (corpo.subarray(0, 5).toString('latin1') !== '%PDF-') throw erro400('o arquivo enviado não é um PDF');
  return corpo;
}

/** Cadastro do emissor (clientes, produtos, unidades) na ordem da tela. */
function cadastro() {
  const db = ler();
  return {
    clientes: db
      .prepare(
        `SELECT codigo, nome_formatado AS nome, COALESCE(prazo_padrao,'') AS prazo
           FROM emissor_clientes ORDER BY nome_formatado COLLATE NOCASE`,
      )
      .all()
      .map((c) => ({ codigo: String(c.codigo ?? '').trim(), nome: c.nome, prazo: c.prazo })),
    produtos: db
      .prepare(
        `SELECT codigo, descricao, COALESCE(unidade,'kg') AS unidade, COALESCE(peso,1) AS peso,
                COALESCE(categoria,'') AS categoria
           FROM emissor_produtos ORDER BY descricao COLLATE NOCASE`,
      )
      .all()
      .map((p) => ({ ...p, codigo: String(p.codigo ?? '').trim() })),
    unidades: db
      .prepare('SELECT sigla, nome FROM emissor_unidades_carregamento ORDER BY sigla COLLATE NOCASE')
      .all()
      .map((u) => ({ ...u, rotulo: `${u.sigla} - ${u.nome}` })),
  };
}

function cadastrarProdutosAusentes(pedidos, escolha = null) {
  const db = bancoCadastros();
  let base = cadastro();
  const cadastrados = [];
  const pendentes = [];
  const vistos = new Set();

  for (const pedido of pedidos) {
    if (pedido.representante_codigo !== REPRESENTANTE_HAJAN || ![3, 9].includes(pedido.operacao)) continue;
    for (const carga of pedido.cargas ?? []) {
      if (!(carga.instrucao || carga.inst_filial)) continue;
      if (carga.unidade === 'MTZ') continue;
      if (escolha && (carga.instrucao !== escolha.instrucao || carga.inst_filial !== escolha.instFilial)) continue;

      for (const item of carga.itens ?? []) {
        const codigo = String(item.codigo ?? '').trim();
        if (!codigo) {
          pendentes.push({
            instrucao: carga.instrucao,
            instFilial: carga.inst_filial,
            codigo,
            descricao: String(item.descricao ?? '').trim(),
            motivo: 'código não identificável',
          });
          continue;
        }
        const chave = `${carga.instrucao}|${carga.inst_filial}|${codigo}|${item.un}`;
        if (vistos.has(chave)) continue;
        vistos.add(chave);
        if (produtoJbs(base, codigo, item.un)) continue;

        const existentes = db.prepare('SELECT ativo FROM cad_produtos WHERE codigo = ?').all(codigo);
        if (existentes.length) {
          if (existentes.length !== 1 || !existentes[0].ativo) {
            pendentes.push({
              instrucao: carga.instrucao,
              instFilial: carga.inst_filial,
              codigo,
              descricao: String(item.descricao ?? '').trim(),
              motivo: 'já existe cadastro inativo ou duplicado; revisar o cadastro',
            });
            continue;
          }
          conciliarCadastros(db);
          base = cadastro();
          if (produtoJbs(base, codigo, item.un)) continue;
          pendentes.push({
            instrucao: carga.instrucao,
            instFilial: carga.inst_filial,
            codigo,
            descricao: String(item.descricao ?? '').trim(),
            motivo: 'já existe cadastro, mas não está disponível para pedidos; revisar o cadastro',
          });
          continue;
        }

        const categorias = categoriasPedidoJbs(base, pedido, carga);
        const inferencia = inferirProdutoJbs(item, categorias.size === 1 ? [...categorias][0] : '');
        if (!inferencia.produto) {
          pendentes.push({
            instrucao: carga.instrucao,
            instFilial: carga.inst_filial,
            codigo,
            descricao: String(item.descricao ?? '').trim(),
            motivo: inferencia.motivo,
          });
          continue;
        }

        const produto = criarCadastroProduto('produtos', inferencia.produto, db);
        base.produtos.push({
          codigo: String(produto.codigo ?? '').trim(),
          descricao: produto.descricao,
          unidade: produto.unidade,
          peso: Number(produto.peso_padrao) || 1,
          categoria: produto.categoria,
        });
        cadastrados.push({
          instrucao: carga.instrucao,
          instFilial: carga.inst_filial,
          codigo: String(produto.codigo ?? '').trim(),
          descricao: produto.descricao,
          categoria: produto.categoria,
        });
      }
    }
  }

  return { cadastro: base, cadastrados, pendentes };
}

/** Pedido montado de uma instrução (Inst. Filial + nº) a partir do PDF, ou null se falta cadastro de produto. */
export function montarDoPdf(pdf, escolha) {
  const pedidos = extrairPedidos(pdf);
  const automatico = cadastrarProdutosAusentes(pedidos, escolha);
  if (automatico.pendentes.some((i) => i.instrucao === escolha.instrucao && i.instFilial === escolha.instFilial)) return null;
  return montarPedidoInstrucao(automatico.cadastro, pedidos, escolha);
}

/** Todas as instruções de caixaria do PDF (carteira ou instrução), já montadas, para refazer os carros. */
export function montadosDoPdf(pdf) {
  const pedidos = extrairPedidos(pdf);
  const automatico = cadastrarProdutosAusentes(pedidos);
  return montarTodasInstrucoes(automatico.cadastro, pedidos)
    .filter((m) => categoriaPermitidaCaixaria(m.categoria))
    .filter((m) => !automatico.pendentes.some((i) => i.instrucao === m.instrucao && i.instFilial === m.instFilial))
    .map((m) => ({ ...m, pedidosDaInstrucao: m.entregas.map((e) => e.pedido_jbs) }));
}

function avisosCadastroAutomatico(resultado, escolha = null) {
  const selecionados = (itens) =>
    itens.filter(
      (item) => !escolha || (item.instrucao === escolha.instrucao && item.instFilial === escolha.instFilial),
    );
  const cadastrados = selecionados(resultado.cadastrados);
  const pendentes = selecionados(resultado.pendentes);
  const avisos = [];
  if (cadastrados.length) {
    avisos.push(
      `Produtos cadastrados automaticamente: ${cadastrados
        .map((item) => `${item.codigo} - ${item.descricao} (${item.categoria})`)
        .join('; ')}.`,
    );
  }
  if (pendentes.length) {
    avisos.push(
      `Não cadastrei automaticamente: ${pendentes
        .map((item) => `${item.codigo || 'sem código'} - ${item.descricao} (${item.motivo})`)
        .join('; ')}.`,
    );
  }
  return avisos;
}

const lerJson = (texto) => {
  try {
    return JSON.parse(texto);
  } catch {
    return null;
  }
};

/** dd/mm/aa → dd/mm/aaaa (a data das anotações vem com o ano curto). */
const anoCompleto = (texto) => texto.replace(/^(\d{2}\/\d{2}\/)(\d{2})$/, '$120$2');

const NOME_ANOTACAO = /CXS n[ºo°]\s*(\d+)\s*-\s*R\d+\s+(\S+)/i;
const DATAS_ANOTACAO = /EMBARQUE:\s*(\d{2}\/\d{2}\/\d{2,4})\s*-\s*ENTREGA:\s*(\d{2}\/\d{2}\/\d{2,4})/;

/**
 * Leituras pela rede custam ~40 ms cada (latência do S:), e as pastas têm centenas de
 * arquivos: tudo é lido em paralelo, sem travar o servidor, e guardado em cache.
 */
async function emParalelo(itens, limite, tarefa) {
  const resultados = new Array(itens.length);
  let proximo = 0;
  const trabalhador = async () => {
    while (proximo < itens.length) {
      const indice = proximo;
      proximo += 1;
      resultados[indice] = await tarefa(itens[indice]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limite, itens.length) }, trabalhador));
  return resultados;
}

/** Data de modificação já consultada (caminho → mtime); zerado a cada 10 minutos. */
const cacheMtime = new Map();
let cacheMtimeDesde = Date.now();

async function mtimeDe(caminho) {
  if (Date.now() - cacheMtimeDesde > 10 * 60_000) {
    cacheMtime.clear();
    cacheMtimeDesde = Date.now();
  }
  if (!cacheMtime.has(caminho)) cacheMtime.set(caminho, (await fsp.stat(caminho)).mtimeMs);
  return cacheMtime.get(caminho);
}

async function listar(pasta) {
  try {
    return await fsp.readdir(pasta);
  } catch {
    return []; // pasta fora do ar
  }
}

/** Planilha de anotações já lida (caminho → mtime e datas). */
const cacheAnotacoes = new Map();

/** Conteúdo de um arquivo de dentro do .xlsx (que é um zip). */
function entradaDoPacote(pacote, nome) {
  const indice = pacote.FullPaths.findIndex((caminho) => caminho.endsWith(`/${nome}`));
  return indice >= 0 ? pacote.FileIndex[indice]?.content : null;
}

/** "Pedido HAJAN CXS nº 3847 - R0 CGR (FRIBOI)-Anotações.xlsx" → nº, sigla e datas do pedido. */
async function anotacoesCxs(limite) {
  const nomes = (await listar(ANOTACOES_CXS_DIR)).filter(
    (nome) => /^Pedido HAJAN CXS n.*\.xlsx$/i.test(nome) && NOME_ANOTACAO.test(nome),
  );
  const lidas = await emParalelo(nomes, 12, async (nome) => {
    const caminho = path.join(ANOTACOES_CXS_DIR, nome);
    try {
      const { mtimeMs } = await fsp.stat(caminho);
      if (mtimeMs < limite) return null;
      let datas = cacheAnotacoes.get(caminho);
      if (!datas || datas.mtimeMs !== mtimeMs) {
        // Como o Emissor Local: só o XML dos textos e da 1ª aba, sem montar a planilha inteira.
        const pacote = XLSX.CFB.read(await fsp.readFile(caminho), { type: 'buffer' });
        const texto = ['xl/sharedStrings.xml', 'xl/worksheets/sheet1.xml']
          .map((entrada) => entradaDoPacote(pacote, entrada))
          .filter(Boolean)
          .map((conteudo) => Buffer.from(conteudo).toString('utf8'))
          .join(' ');
        const achado = DATAS_ANOTACAO.exec(texto);
        datas = {
          mtimeMs,
          embarque: achado ? anoCompleto(achado[1]) : '',
          entrega: achado ? anoCompleto(achado[2]) : '',
        };
        cacheAnotacoes.set(caminho, datas);
      }
      if (!datas.embarque) return null;
      const achadoNome = NOME_ANOTACAO.exec(nome);
      return {
        numero: achadoNome[1],
        sigla: achadoNome[2].toUpperCase(),
        embarque: datas.embarque,
        entrega: datas.entrega,
      };
    } catch {
      return null; // planilha aberta/corrompida: só ignora
    }
  });
  return lidas.filter(Boolean);
}

/** Clone da rede já lido (caminho → mtime e texto). */
const cacheClones = new Map();

/**
 * Pedidos HAJAN já gerados nos últimos `dias`: histórico semanal, planilhas de anotações CXS,
 * clones do banco e o índice de clones da rede (que pode ter sido atualizado depois do banco).
 */
export async function pedidosEmitidos(dias = 90) {
  const limite = Number.isFinite(dias) ? Date.now() - dias * DIA : 0;
  const corte = new Date(limite).toISOString().slice(0, 19);
  const db = ler();
  const emitidos = [];
  const vistos = new Map();
  const categoriasPorNumero = new Map();
  const adicionar = (item) => {
    const categoria = [...(item.categorias ?? [])].sort().join('-');
    const chave = `${item.numero}|${categoria}|${item.sigla}|${item.embarque}|${item.entrega}`;
    const existente = vistos.get(chave);
    if (existente) {
      for (const categoria of item.categorias ?? []) existente.categorias.add(categoria);
      return;
    }
    const emitido = {
      ...item,
      categorias: new Set(item.categorias ?? []),
      pedidosJbs: new Set(),
      instFiliais: new Set(),
    };
    vistos.set(chave, emitido);
    emitidos.push(emitido);
  };
  for (const linha of db
    .prepare('SELECT numero, categoria, sigla, data_embarque, data_entrega FROM emissor_pedidos_semana WHERE criado_em >= ?')
    .all(corte)) {
    const numero = String(linha.numero);
    const categorias = categoriasPorNumero.get(numero) ?? [];
    categorias.push(String(linha.categoria ?? ''));
    categoriasPorNumero.set(numero, categorias);
    adicionar({
      numero,
      categorias: [String(linha.categoria ?? '')],
      sigla: String(linha.sigla ?? '').toUpperCase(),
      embarque: dataBr(linha.data_embarque),
      entrega: dataBr(linha.data_entrega),
    });
  }
  // Planilhas de anotações CXS: pedidos digitados sem índice de clonagem.
  for (const anotacao of await anotacoesCxs(limite)) adicionar({ ...anotacao, categorias: ['CXS'] });

  const payloads = new Map();
  for (const linha of db
    .prepare('SELECT numero, categoria, payload FROM emissor_pedidos_clonagem WHERE criado_em >= ?')
    .all(corte)) {
    payloads.set(`${linha.categoria}|${linha.numero}`, {
      numero: String(linha.numero),
      categoria: String(linha.categoria ?? ''),
      texto: linha.payload,
    });
  }
  const nomes = (await listar(CLONES_DIR)).filter((nome) => nome.toLowerCase().endsWith('.json'));
  const clones = await emParalelo(nomes, 12, async (nome) => {
    const caminho = path.join(CLONES_DIR, nome);
    try {
      const { mtimeMs } = await fsp.stat(caminho);
      if (mtimeMs < limite) return null;
      let lido = cacheClones.get(caminho);
      if (!lido || lido.mtimeMs !== mtimeMs) {
        lido = { mtimeMs, texto: await fsp.readFile(caminho, 'utf8') };
        cacheClones.set(caminho, lido);
      }
      return [nome, lido.texto];
    } catch {
      return null; // arquivo sumiu ou está sendo gravado: fica de fora desta vez
    }
  });
  for (const par of clones) {
    if (!par) continue;
    const payload = lerJson(par[1]);
    if (!payload) continue;
    const nomeTipado = /^((?:CXS|PÇS|CHQ|SPG)(?:-(?:CXS|PÇS|CHQ|SPG))*)-(\d+)\.json$/i.exec(par[0]);
    const numero = String(payload.numero ?? nomeTipado?.[2] ?? par[0].replace(/\.json$/i, ''));
    const categoriasArquivo = nomeTipado?.[1]?.toUpperCase().split('-') ?? [];
    const categoria = categoriaDoClone(payload, categoriasArquivo.length ? categoriasArquivo : categoriasPorNumero.get(numero) ?? []);
    payloads.set(`${categoria}|${numero}`, { numero, categoria, texto: par[1] });
  }
  for (const { numero, categoria, texto } of payloads.values()) {
    const payload = lerJson(texto);
    if (payload) emitidos.push(emitidoDoPayload(numero, payload, [categoria]));
  }
  return emitidos;
}

/**
 * Cargas CXS recentes com Inst. Filial anotada também contam como pedido feito. Só para a situação
 * mostrada na Caixaria: o transporte continua olhando apenas `pedidosEmitidos`.
 */
export function emitidosDasCargas(db, dias = 90) {
  const corte = new Date(Date.now() - dias * DIA).toISOString().slice(0, 10);
  return db
    .prepare(
      `SELECT number, ship_date, COALESCE(delivery_date_override, delivery_date) AS delivery_date, branch_instruction FROM orders
        WHERE type = 'CXS' AND ship_date >= ? AND COALESCE(branch_instruction, '') <> ''`,
    )
    .all(corte)
    .map((carga) => ({
      numero: String(carga.number),
      sigla: '',
      embarque: dataBr(carga.ship_date),
      entrega: dataBr(carga.delivery_date),
      pedidosJbs: new Set(),
      // o sistema preenche com ponto ("500.123"); o PDF da JBS traz só os dígitos
      instFiliais: new Set(
        (String(carga.branch_instruction).match(/\d{1,3}(?:\.\d{3})+|\d{4,}/g) ?? []).map((n) => n.replaceAll('.', '')),
      ),
    }));
}

const emitidosParaSituacao = async () => [...(await pedidosEmitidos()), ...emitidosDasCargas(ler())];

/** Pedidos que já cobrem algum pedido JBS ou Inst. Filial destas entregas (o lote não repete). */
export async function pedidosJaFeitos(entregas) {
  const emitidos = await emitidosParaSituacao();
  const numeros = entregas.flatMap(({ jbs = {} }) => {
    const status = statusPedidoHajan({ pedidosJbs: [jbs.pedido_jbs], instFilial: jbs.inst_filial }, emitidos);
    return status.tipo === 'gerado' ? status.numeros : [];
  });
  return [...new Set(numeros)];
}

/**
 * Números dos pedidos em Cargas: há os que vieram de planilha e não estão no histórico. Vale
 * qualquer tipo; quem separa é a faixa de cada série.
 */
function numerosDasCargas(dias) {
  const limite = Number.isFinite(dias) ? Date.now() - dias * DIA : 0;
  const corte = new Date(limite).toISOString().slice(0, 10);
  try {
    return ler()
      .prepare('SELECT number, type FROM orders WHERE ship_date >= ?')
      .all(corte)
      .map((c) => ({
        numero: Number(c.number),
        categoria: String(c.type ?? '').toUpperCase() === 'PCS' ? 'PÇS' : String(c.type ?? '').toUpperCase(),
      }));
  } catch {
    return []; // banco sem a parte de Cargas
  }
}

/** Próximo nº de cada série pedida, olhando as pastas uma vez só, os pedidos registrados e as Cargas. */
export async function proximosNumeros(series) {
  // CHQ e SPG começam em 1, então pedidos antigos também ocupam seus números.
  const precisaHistoricoCompleto = series.some((serie) => ['CHQ', 'SPG'].includes(serie));
  const [emitidosRecentes, emitidosHistoricos, cargasRecentes, cargasHistoricas] = await Promise.all([
    pedidosEmitidos(120),
    precisaHistoricoCompleto ? pedidosEmitidos(Infinity) : Promise.resolve([]),
    numerosDasCargas(120),
    precisaHistoricoCompleto ? numerosDasCargas(Infinity) : Promise.resolve([]),
  ]);
  const limiteRecente = Date.now() - 120 * DIA;
  const limitePorSerie = new Map(
    series.map((serie) => [serie, ['CHQ', 'SPG'].includes(serie) ? 0 : limiteRecente]),
  );
  const padroes = series.map((serie) => [
    serie,
    new RegExp(`${serie}\\s*n[ºo°]\\s*(\\d+)`, 'i'),
    new RegExp(`Pedido ${serie}\\s+(\\d+)\\b`, 'i'),
  ]);
  const porSerie = new Map(
    series.map((serie) => [
      serie,
      [
        ...(['CHQ', 'SPG'].includes(serie) ? emitidosHistoricos : emitidosRecentes)
          .filter((pedido) => pedido.categorias?.has(serie))
          .map((pedido) => Number(pedido.numero))
          .filter(Number.isInteger),
        ...(['CHQ', 'SPG'].includes(serie) ? cargasHistoricas : cargasRecentes)
          .filter((carga) => carga.categoria === serie)
          .map((carga) => carga.numero)
          .filter(Number.isInteger),
      ],
    ]),
  );
  const candidatos = [];
  for (const pasta of NUMERACAO_DIRS) {
    for (const nome of await listar(pasta)) {
      const achados = padroes
        .map(([serie, padrao, alternativo]) => [serie, padrao.exec(nome) ?? alternativo.exec(nome)])
        .filter(([, achado]) => achado);
      if (achados.length) candidatos.push([path.join(pasta, nome), achados]);
    }
  }
  const recentes = await emParalelo(candidatos, 16, async ([caminho]) => {
    try {
      return await mtimeDe(caminho);
    } catch {
      return -1;
    }
  });
  candidatos.forEach(([, achados], indice) => {
    for (const [serie, achado] of achados) {
      if (recentes[indice] >= limitePorSerie.get(serie)) porSerie.get(serie).push(Number(achado[1]));
    }
  });
  return new Map(series.map((serie) => [serie, proximoNumeroSerie(serie, porSerie.get(serie))]));
}

// Esquenta os caches pouco depois de o servidor subir: a 1ª importação do dia não espera a rede.
if (!process.env.NODE_TEST_CONTEXT) {
  setTimeout(() => {
    proximosNumeros(['CXS', 'PÇS', 'CHQ', 'SPG']).catch(() => {});
  }, 10_000).unref();
}

export const TABELA_INSTRUCOES = `CREATE TABLE IF NOT EXISTS emissor_instrucoes_jbs (
  instrucao TEXT NOT NULL,
  inst_filial TEXT NOT NULL,
  unidade TEXT NOT NULL,
  dt_instrucao TEXT,
  embarque TEXT,
  entrega TEXT,
  pedidos_jbs TEXT NOT NULL,
  pedidos_texto TEXT,
  criado_em TEXT NOT NULL,
  atualizado_em TEXT NOT NULL,
  PRIMARY KEY (instrucao, inst_filial))`;

/** Guarda (ou atualiza) as instruções da 1ª etapa. Devolve quantas gravou. */
function salvarInstrucoes(instrucoes) {
  if (!instrucoes.length) return 0;
  const db = gravar();
  const agora = new Date().toISOString().slice(0, 19);
  db.exec(TABELA_INSTRUCOES);
  const inserir = db.prepare(
    `INSERT INTO emissor_instrucoes_jbs (instrucao, inst_filial, unidade, dt_instrucao, embarque, entrega,
       pedidos_jbs, pedidos_texto, criado_em, atualizado_em) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (instrucao, inst_filial) DO UPDATE SET unidade=excluded.unidade,
       dt_instrucao=excluded.dt_instrucao, embarque=excluded.embarque, entrega=excluded.entrega,
       pedidos_jbs=excluded.pedidos_jbs, pedidos_texto=excluded.pedidos_texto,
       atualizado_em=excluded.atualizado_em`,
  );
  db.exec('BEGIN IMMEDIATE');
  try {
    for (const inst of instrucoes) {
      inserir.run(
        inst.instrucao,
        inst.instFilial,
        inst.unidade,
        inst.dtInstrucao,
        inst.embarque,
        inst.entrega,
        JSON.stringify(inst.pedidosJbs),
        inst.pedidosTexto,
        agora,
        agora,
      );
    }
    db.exec('COMMIT');
  } catch (erro) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // já desfeita
    }
    throw erro;
  }
  return instrucoes.length;
}

/** Instruções guardadas nos últimos `dias` (mais novas primeiro). */
function instrucoesSalvas(dias = 60) {
  const db = ler();
  const existe = db
    .prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='emissor_instrucoes_jbs'")
    .get();
  if (!existe) return [];
  const corte = new Date(Date.now() - dias * DIA).toISOString().slice(0, 19);
  return db
    .prepare(
      `SELECT instrucao, inst_filial, unidade, dt_instrucao, embarque, entrega, pedidos_jbs, pedidos_texto
         FROM emissor_instrucoes_jbs WHERE atualizado_em >= ?
        ORDER BY atualizado_em DESC, unidade, inst_filial`,
    )
    .all(corte)
    .map((linha) => ({
      instrucao: linha.instrucao,
      instFilial: linha.inst_filial,
      unidade: linha.unidade,
      dtInstrucao: linha.dt_instrucao ?? '',
      embarque: linha.embarque ?? '',
      entrega: linha.entrega ?? '',
      pedidosJbs: Array.isArray(lerJson(linha.pedidos_jbs)) ? lerJson(linha.pedidos_jbs) : [],
      pedidosTexto: linha.pedidos_texto ?? '',
    }));
}

router.post('/jbs/relatorio', corpoPdf, async (req, res) => {
  try {
    const pdf = pdfDoCorpo(req);
    let pedidos;
    try {
      pedidos = extrairPedidos(pdf);
    } catch (erro) {
      console.error('falha ao ler o PDF de pedidos JBS:', erro);
      pedidos = [];
    }
    const automatico = cadastrarProdutosAusentes(pedidos);
    const base = automatico.cadastro;
    const emitidos = await emitidosParaSituacao();
    const analise = analisarRelatorio(base, pedidos, emitidos);
    let salvas = 0;
    const avisos = avisosCadastroAutomatico(automatico);
    try {
      // 1ª etapa: a lista de instruções fica guardada para a 2ª etapa.
      salvas = salvarInstrucoes(analise.instrucoes);
    } catch (erro) {
      console.error('falha ao guardar a lista de instruções JBS:', erro);
      avisos.push('não consegui guardar a lista de instruções neste servidor');
    }
    // com as instruções já guardadas: data que é da outra instrução do mesmo pedido não é mudança
    const guardadas = instrucoesSalvas();
    for (const g of analise.grupos) g.status = separarDatas(g.status, g.instFilial, emitidos, guardadas);
    const numeros = await proximosNumeros([...new Set(analise.grupos.map((g) => serieDoPedido(g.categoria)))]);
    const grupos = analise.grupos.map((grupo) => ({
      ...grupo,
      numero: numeros.get(serieDoPedido(grupo.categoria)) ?? '',
    }));
    // já chegou o PDF desta instrução? então ela não precisa ser pedida de novo
    let recebidas = new Map();
    try {
      recebidas = recebidasPorInstrucao();
    } catch (erro) {
      console.error('falha ao ler os PDFs de instrução recebidos:', erro);
    }
    const instrucoes = analise.instrucoes.map((i) => ({ ...i, pdfRecebido: recebidas.has(`${i.instrucao}|${i.instFilial}`) }));
    res.json({ ...analise, instrucoes, grupos, salvas, avisos });
  } catch (erro) {
    responderErro(res, erro, 'não consegui ler o relatório de pedidos JBS');
  }
});

/**
 * O quadro das instruções de um dia cheio passa do limite comum de 64 KB. Quem monta o
 * servidor aplica este leitor antes do leitor comum: o primeiro que lê o corpo é o que vale.
 */
export function aceitarSolicitacaoGrande(app) {
  app.use('/api/emissor/jbs/solicitacao', express.json({ limit: '2mb' }));
}

const texto = (valor, limite = 300) => String(valor ?? '').slice(0, limite);
const lista = (valor, limite) => (Array.isArray(valor) ? valor.slice(0, limite) : []);

/** Só o que o PDF desenha, com tamanho limitado. */
const grupoDaSolicitacao = (g) => ({
  instFilial: texto(g?.instFilial, 20),
  instrucao: texto(g?.instrucao, 20),
  unidade: texto(g?.unidade, 12),
  embarque: texto(g?.embarque, 10),
  entrega: texto(g?.entrega, 10),
  linhas: lista(g?.linhas, 100).map((l) => ({
    escala: texto(l?.escala, 10),
    pedidoJbs: texto(l?.pedidoJbs, 20),
    operacao: texto(l?.operacao, 4),
    cliente: texto(l?.cliente),
    destino: texto(l?.destino),
    itens: texto(l?.itens, 4000),
    peso: Number(l?.peso) || 0,
    valor: Number(l?.valor) || 0,
    situacao: texto(l?.situacao, 40),
  })),
});

router.post('/jbs/solicitacao', async (req, res) => {
  try {
    const grupos = lista(req.body?.grupos, 100).map(grupoDaSolicitacao).filter((g) => g.linhas.length);
    if (!grupos.length) return res.status(400).json({ error: 'escolha ao menos uma instrução' });
    const data = /^\d{4}-\d{2}-\d{2}$/.test(req.body?.data) ? req.body.data : new Date().toISOString().slice(0, 10);
    res.type('application/pdf').send(await gerarSolicitacaoPdf({ data, grupos }));
  } catch (erro) {
    responderErro(res, erro, 'não consegui gerar o PDF das instruções');
  }
});

router.get('/jbs/instrucoes', async (req, res) => {
  try {
    const instrucoes = instrucoesSalvas();
    const emitidos = instrucoes.length ? await emitidosParaSituacao() : [];
    // PDFs que chegaram pelo Gmail (pasta do Drive); sem eles, a lista funciona como antes.
    let recebidas = new Map();
    let comErro = [];
    try {
      recebidas = recebidasPorInstrucao();
      comErro = recebidosComErro();
    } catch (erro) {
      console.error('falha ao ler os PDFs de instrução recebidos:', erro);
    }
    const chave = (inst) => `${inst.instrucao}|${inst.instFilial}`;
    const naLista = new Set(instrucoes.map(chave));
    const recebidosForaDaLista = [...recebidas]
      .filter(([k]) => !naLista.has(k))
      .map(([k, recebido]) => {
        const [instrucao, instFilial] = k.split('|');
        return { ...recebido, instrucao, instFilial };
      })
      .sort((a, b) => b.recebidoEm.localeCompare(a.recebidoEm));
    res.json({
      instrucoes: instrucoes.map((inst) => ({
        ...inst,
        status: statusPedidoHajan(inst, emitidos),
        recebido: recebidas.get(chave(inst)) ?? null,
      })),
      recebidosForaDaLista,
      recebidosComErro: comErro,
      drive: situacaoInstrucoesDrive(),
    });
  } catch (erro) {
    responderErro(res, erro, 'não consegui ler a lista de instruções JBS');
  }
});

router.post('/jbs/sincronizar-instrucoes', async (req, res) => {
  try {
    const resumo = await sincronizarInstrucoesAgora();
    res.json({ ok: true, emAndamento: resumo === null, resumo, drive: situacaoInstrucoesDrive() });
  } catch (erro) {
    if (erro?.status === 400) return res.status(400).json({ error: erro.message });
    res.status(502).json({ error: `não consegui ler a pasta do Drive: ${erro.message}`, drive: situacaoInstrucoesDrive() });
  }
});

router.get('/jbs/instrucao-recebida/:driveId', async (req, res) => {
  try {
    const pdf = pdfRecebido(req.params.driveId);
    const escolha = { instrucao: String(req.query.instrucao ?? ''), instFilial: String(req.query.instFilial ?? '') };
    let montado = null;
    if (pdf && escolha.instrucao) {
      let pedidos = [];
      try {
        pedidos = extrairPedidos(pdf);
      } catch (erro) {
        console.error('falha ao ler o PDF de instrução recebido:', erro);
      }
      const automatico = cadastrarProdutosAusentes(pedidos, escolha);
      const avisos = avisosCadastroAutomatico(automatico, escolha);
      if (automatico.pendentes.some((item) => item.instrucao === escolha.instrucao && item.instFilial === escolha.instFilial)) {
        throw erro400(avisos.join(' '));
      }
      montado = montarPedidoInstrucao(automatico.cadastro, pedidos, escolha);
      if (montado) montado.avisos.push(...avisos);
    }
    if (!montado) return res.status(404).json({ error: 'PDF recebido não encontrado' });
    res.json(await completarMontado(montado));
  } catch (erro) {
    responderErro(res, erro, 'não consegui ler o PDF de instrução recebido');
  }
});

/**
 * Botão "Atualizar o pedido" (nº em `numero`): aplica ao pedido já feito o que a instrução escolhida
 * traz de novo. O PDF vem do corpo ou, com `driveId`, do que chegou pelo Gmail. Com `grupo`, o PDF é o
 * relatório "Pedido Comercial" e valem a carga com esse rótulo e as outras do mesmo pedido.
 */
router.post('/jbs/atualizar-pedido', corpoPdf, async (req, res) => {
  try {
    const numero = String(req.query.numero ?? '');
    if (!/^\d{1,10}$/.test(numero)) throw erro400('informe o número do pedido (só dígitos)');
    const escolha = { instrucao: String(req.query.instrucao ?? ''), instFilial: String(req.query.instFilial ?? '') };
    const driveId = String(req.query.driveId ?? '');
    const grupo = String(req.query.grupo ?? '');
    const pdf = driveId ? pdfRecebido(driveId) : pdfDoCorpo(req);
    if (!pdf) return res.status(404).json({ error: 'PDF da instrução não encontrado' });
    const pedidos = extrairPedidos(pdf);
    const automatico = cadastrarProdutosAusentes(pedidos, grupo ? undefined : escolha);
    if (!grupo && automatico.pendentes.some((i) => i.instrucao === escolha.instrucao && i.instFilial === escolha.instFilial)) {
      throw erro400(avisosCadastroAutomatico(automatico, escolha).join(' '));
    }
    let montado;
    if (grupo) {
      // todas as cargas do relatório que são deste pedido entram na mesma correção
      const { grupos } = analisarRelatorio(automatico.cadastro, pedidos, await emitidosParaSituacao());
      const clicada = grupos.find((g) => g.rotulo === grupo);
      const irmas = grupos.filter((g) => g !== clicada && g.status.tipo === 'gerado' && g.status.numeros.includes(numero));
      montado = clicada && [clicada, ...irmas];
    } else {
      montado = montarPedidoInstrucao(automatico.cadastro, pedidos, escolha);
    }
    if (!montado) return res.status(404).json({ error: grupo ? 'essa carga não está no relatório' : 'essa instrução não está no PDF' });
    const { agentesReais } = await import('./pedidosRegerar.js');
    const { atualizarPedidoComMontado } = await import('./atualizarPedidoJbs.js');
    const db = gravar();
    const opcoes = { datasDoPedidoTodo: req.query.datas === 'pedido' };
    return res.json(await atualizarPedidoComMontado(db, numero, montado, agentesReais(db), undefined, opcoes));
  } catch (erro) {
    return responderErro(res, erro, 'não consegui atualizar o pedido');
  }
});

/** Pedido montado de uma instrução + situação do pedido HAJAN, se está na lista e o próximo nº. */
async function completarMontado(montado) {
  if (!categoriaPermitidaCaixaria(montado.categoria)) {
    throw erro400(`categoria ${montado.categoria} fora da automação de caixaria (somente CHQ, CXS e SPG)`);
  }
  const fonte = {
    instFilial: montado.instFilial,
    outrasCargas: montado.outrasCargas,
    pedidosJbs: montado.entregas.map((e) => e.pedido_jbs),
    unidade: montado.sigla,
    embarque: montado.data_embarque,
    entrega: montado.data_entrega,
    placas: montado.entregas.map((e) => e.placa),
    motoristas: montado.entregas.map((e) => e.motorista),
    transportadoras: montado.entregas.map((e) => e.transportadora),
    produtos: montado.entregas.flatMap((e) => e.produtos ?? []),
  };
  const emitidos = await emitidosParaSituacao();
  const status = {
    ...statusPedidoHajan(fonte, emitidos),
    mudancas: mudancasDoPedido(fonte, emitidos),
    alteracoes: alteracoesDoPedido(fonte, emitidos),
  };
  const salvas = instrucoesSalvas();
  const salva = salvas.find(
    (inst) => inst.instrucao === montado.instrucao && inst.instFilial === montado.instFilial,
  );
  const naLista = Boolean(salva);
  // a carteira (1ª etapa) lista os pedidos JBS da instrução; o PDF de instrução precisa trazer todos
  const noPdf = new Set(fonte.pedidosJbs.map(String));
  const foraDoPdf = (salva?.pedidosJbs ?? []).map(String).filter((n) => !noPdf.has(n));
  if (foraDoPdf.length) {
    montado.avisos = [
      ...montado.avisos,
      `A carteira tem na instrução ${montado.instrucao} o(s) pedido(s) JBS ${foraDoPdf.join(', ')}, que não está(ão) neste PDF: confira se falta entrega.`,
    ];
  }
  const serie = serieDoPedido(montado.categoria);
  const numero = (await proximosNumeros([serie])).get(serie) ?? '';
  return { encontrado: true, ...montado, numero, status: separarDatas(status, montado.instFilial, emitidos, salvas), naLista };
}

/** O PDF enviado (carteira ou instrução) refaz os carros: entra e sai cliente conforme as instruções dele. A prévia (rota abaixo) só lê. */
router.post('/jbs/instrucao/trocas', corpoPdf, async (req, res) => {
  try {
    const { agentesReais } = await import('./pedidosRegerar.js');
    const { avisoDeTroca, refazerCarros } = await import('../cargas/trocasDeCarro.js');
    const db = gravar();
    const resultados = await refazerCarros(db, montadosDoPdf(pdfDoCorpo(req)), agentesReais(db));
    res.json({ avisos: resultados.map((r) => `${avisoDeTroca(r).titulo}: ${avisoDeTroca(r).mensagem}`) });
  } catch (erro) {
    responderErro(res, erro, 'não consegui conferir as trocas de carro');
  }
});

router.post('/jbs/instrucao', corpoPdf, async (req, res) => {
  try {
    const pdf = pdfDoCorpo(req);
    let pedidos;
    try {
      pedidos = extrairPedidos(pdf);
    } catch (erro) {
      console.error('falha ao ler o PDF de instrução JBS:', erro);
      pedidos = [];
    }
    const automatico = cadastrarProdutosAusentes(pedidos);
    const avisos = avisosCadastroAutomatico(automatico);
    const montadas = montarTodasInstrucoes(automatico.cadastro, pedidos);
    const completas = [];
    for (const montado of montadas) {
      const pendentes = automatico.pendentes.filter(
        (item) => item.instrucao === montado.instrucao && item.instFilial === montado.instFilial,
      );
      if (pendentes.length) {
        avisos.push(`Instrução ${montado.instrucao} (${montado.instFilial}) não montada: há produto sem cadastro inferível.`);
        continue;
      }
      if (!categoriaPermitidaCaixaria(montado.categoria)) {
        avisos.push(`Instrução ${montado.instrucao} (${montado.instFilial}) ignorada: categoria ${montado.categoria} fora da automação de caixaria.`);
        continue;
      }
      completas.push(await completarMontado(montado));
    }
    res.json({ encontrado: completas.length > 0, montadas: completas, avisos });
  } catch (erro) {
    responderErro(res, erro, 'não consegui ler o PDF da instrução JBS');
  }
});
