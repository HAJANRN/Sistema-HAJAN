/**
 * Importação, uma vez, do histórico do Emissor Local (`hajan_pedidos.db`): o site passa a saber
 * o que já foi pedido. Só acrescenta: nada do que já existe no site é alterado.
 */
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { TABELA_INSTRUCOES } from './emissorJbs.js';
import { categoriaDoClone, prepararClonesPorCategoria } from './emissorIdentidade.js';

const CABECALHO = 'SQLite format 3\0';
const DATA_ISO = /^\d{4}-\d{2}-\d{2}$/;
const NUMERO = /^\d{1,10}$/;
const SIGLA = /^[\p{L}\d]{1,6}$/u;
const MOMENTO = /^\d{4}-\d{2}-\d{2}T/;
const CODIGO_JBS = /^\d{1,12}$/;

const COLUNAS = {
  semana: ['numero', 'categoria', 'sigla', 'data_embarque', 'data_entrega', 'criado_em', 'linhas'],
  clones: ['numero', 'criado_em', 'payload'],
  instrucoes: [
    'instrucao', 'inst_filial', 'unidade', 'dt_instrucao', 'embarque', 'entrega',
    'pedidos_jbs', 'pedidos_texto', 'criado_em', 'atualizado_em',
  ],
};
const TABELAS = { semana: 'pedidos_semana', clones: 'pedidos_clonagem', instrucoes: 'instrucoes_jbs' };

const recusado = () =>
  Object.assign(new Error('este arquivo não é o banco do Emissor Local (hajan_pedidos.db)'), { status: 400 });

function temCabecalhoSqlite(caminho) {
  const inicio = Buffer.alloc(CABECALHO.length);
  const arquivo = fs.openSync(caminho, 'r');
  try {
    fs.readSync(arquivo, inicio, 0, inicio.length, 0);
  } finally {
    fs.closeSync(arquivo);
  }
  return inicio.toString('latin1') === CABECALHO;
}

/** Lê as três tabelas do banco enviado, sem gravar nele. */
export function lerHistorico(caminho) {
  if (!temCabecalhoSqlite(caminho)) throw recusado();
  let db;
  try {
    db = new DatabaseSync(caminho, { readOnly: true });
    return Object.fromEntries(
      Object.entries(TABELAS).map(([chave, tabela]) => [
        chave,
        db.prepare(`SELECT ${COLUNAS[chave].join(', ')} FROM ${tabela}`).all(),
      ]),
    );
  } catch {
    throw recusado(); // tabela ou coluna faltando, arquivo truncado ou banco corrompido
  } finally {
    db?.close();
  }
}

const SEM_HISTORICO = { semana: [], clones: [], instrucoes: [] };

/** "27/11/2026" (ou já em ISO) no formato de `criado_em`. */
function momentoDe(data) {
  const br = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(data ?? ''));
  if (br) return `${br[3]}-${br[2]}-${br[1]}T00:00:00`;
  return DATA_ISO.test(String(data ?? '')) ? `${data}T00:00:00` : '';
}

/**
 * Junta os arquivos `.json` da pasta `_clone_data` ao que veio do banco. O clone do banco ganha do
 * arquivo com o mesmo nº; arquivo ilegível segue adiante para ser contado como incompleto.
 */
export function juntarPasta(historico = SEM_HISTORICO, arquivos = []) {
  const categoriasPorNumero = new Map();
  for (const linha of historico.semana) {
    const categorias = categoriasPorNumero.get(String(linha.numero)) ?? [];
    categorias.push(linha.categoria);
    categoriasPorNumero.set(String(linha.numero), categorias);
  }
  const identidade = (clone) => {
    const payload = lerJson(clone.payload);
    const categoriasFallback = clone.categoria
      ? String(clone.categoria).split('-')
      : categoriasPorNumero.get(String(clone.numero)) ?? [];
    return `${clone.numero}|${categoriaDoClone(payload, categoriasFallback)}`;
  };
  const noBanco = new Set(historico.clones.map(identidade));
  const daPasta = arquivos.map(({ nome, texto }) => {
    const payload = lerJson(texto);
    const arquivoTipado = /^((?:CXS|PÇS|CHQ|SPG)(?:-(?:CXS|PÇS|CHQ|SPG))*)-(\d+)\.json$/i.exec(nome);
    const numero = String(payload?.numero ?? arquivoTipado?.[2] ?? nome.replace(/\.json$/i, ''));
    const categoria = categoriaDoClone(
      payload,
      arquivoTipado?.[1] ? arquivoTipado[1].toUpperCase().split('-') : categoriasPorNumero.get(numero) ?? [],
    );
    return {
      numero,
      categoria,
      criado_em: momentoDe(payload?.data_pedido) || momentoDe(payload?.data_embarque),
      payload: texto,
    };
  });
  return {
    ...historico,
    clones: [...historico.clones, ...daPasta.filter((clone) => !noBanco.has(identidade(clone)))],
  };
}

function lerJson(texto) {
  try {
    return JSON.parse(texto);
  } catch {
    return undefined;
  }
}

/** Texto que casa o formato; número ou blob no lugar de texto não passam. */
const casa = (formato, valor) => typeof valor === 'string' && formato.test(valor);
const textoOuVazio = (valor) => valor === null || typeof valor === 'string';

const linhaValida = (r) =>
  ['CXS', 'PÇS', 'CHQ', 'SPG'].includes(r.categoria) &&
  casa(SIGLA, r.sigla) &&
  casa(DATA_ISO, r.data_embarque) &&
  casa(DATA_ISO, r.data_entrega) &&
  casa(MOMENTO, r.criado_em) &&
  Array.isArray(lerJson(r.linhas));

const cloneValido = (c) => casa(MOMENTO, c.criado_em) && Array.isArray(lerJson(c.payload)?.entregas);

/** A lista de instruções lê estes campos sem conferir: o que não bate fica de fora. */
const instrucaoValida = (i) =>
  casa(CODIGO_JBS, i.instrucao) &&
  (i.inst_filial === '' || casa(CODIGO_JBS, i.inst_filial)) &&
  typeof i.unidade === 'string' &&
  [i.dt_instrucao, i.embarque, i.entrega, i.pedidos_texto].every(textoOuVazio) &&
  Array.isArray(lerJson(i.pedidos_jbs)) &&
  casa(MOMENTO, i.criado_em) &&
  casa(MOMENTO, i.atualizado_em);

const temTabela = (db, nome) =>
  Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(nome));

const unidadeDe = (payload) => String(payload?.unidade ?? '').split(' - ')[0].trim().toUpperCase();

/** O pedido do site com o mesmo nº é este mesmo (e não outro que reusou o número)? */
function mesmoPedido(local, noSite, cloneNoSite) {
  const chaveDe = (r) => `${r.sigla}|${r.data_embarque}`;
  const doSite = lerJson(cloneNoSite);
  // sem histórico semanal no arquivo (pedido só da pasta), compara clone com clone
  if (!local.semana.length) {
    return local.clones.every((c) => {
      const dele = lerJson(c.payload);
      const sigla = unidadeDe(dele);
      const embarque = momentoDe(dele?.data_embarque).slice(0, 10);
      if (noSite.length) {
        return noSite.some((r) => r.sigla === sigla && (!embarque || r.data_embarque === embarque));
      }
      return unidadeDe(doSite) === sigla && momentoDe(doSite?.data_embarque).slice(0, 10) === embarque;
    });
  }
  if (noSite.length) {
    const chaves = new Set(noSite.map(chaveDe));
    return local.semana.every((r) => chaves.has(chaveDe(r)));
  }
  return doSite !== undefined && local.semana.every((r) => r.sigla === unidadeDe(doSite));
}

/** Separa por número e categoria o que entra do que já existe, conflita ou veio quebrado. */
export function planejarImportacao(db, historico) {
  prepararClonesPorCategoria(db);
  const categoriasPorNumero = new Map();
  for (const linha of historico.semana) {
    const categorias = categoriasPorNumero.get(String(linha.numero)) ?? [];
    categorias.push(String(linha.categoria ?? ''));
    categoriasPorNumero.set(String(linha.numero), categorias);
  }
  const porIdentidade = new Map();
  const obter = (numero, categoria) => {
    const chave = `${numero}|${categoria}`;
    if (!porIdentidade.has(chave)) porIdentidade.set(chave, { numero: String(numero), categoria, semana: [], clones: [] });
    return porIdentidade.get(chave);
  };
  const clonesComCategoria = historico.clones.map((linha) => {
    const numero = String(linha.numero);
    const payload = lerJson(linha.payload);
    const categoriasFallback = linha.categoria
      ? String(linha.categoria).split('-')
      : categoriasPorNumero.get(numero) ?? [];
    const categoria = categoriaDoClone(payload, categoriasFallback);
    return { ...linha, numero, categoria };
  });
  for (const linha of clonesComCategoria) obter(linha.numero, linha.categoria).clones.push(linha);
  for (const linha of historico.semana) {
    const numero = String(linha.numero);
    const correspondentes = [...porIdentidade.values()].filter(
      (pedido) => pedido.numero === numero && pedido.categoria.split('-').includes(String(linha.categoria)),
    );
    const pedido = correspondentes.length === 1 ? correspondentes[0] : obter(numero, String(linha.categoria));
    pedido.semana.push(linha);
  }

  const semanaDoSite = db.prepare('SELECT categoria, sigla, data_embarque FROM emissor_pedidos_semana WHERE numero = ?');
  const cloneDoSite = db.prepare('SELECT payload FROM emissor_pedidos_clonagem WHERE numero = ? AND categoria = ?');
  const plano = {
    novos: [], jaExistem: [], completados: [], conflitos: [], invalidos: [], semana: [], clones: [], instrucoes: [],
  };

  for (const local of porIdentidade.values()) {
    const { numero, categoria } = local;
    if (!NUMERO.test(numero) || !local.semana.every(linhaValida) || !local.clones.every(cloneValido)) {
      plano.invalidos.push(numero);
      continue;
    }
    const categorias = categoria.split('-');
    const noSite = semanaDoSite.all(numero).filter((linha) => categorias.includes(String(linha.categoria)));
    const clone = cloneDoSite.get(numero, categoria);
    if (noSite.length || clone) {
      if (!mesmoPedido(local, noSite, clone?.payload)) {
        plano.conflitos.push(numero);
        continue;
      }
      // Banco e pasta podem vir em envios separados: entra a parte que ainda falta deste pedido.
      const faltaResumo = !noSite.length && lerJson(clone.payload)?.importado && local.semana.length > 0;
      const faltaClone = !clone && local.clones.length > 0;
      if (faltaResumo) plano.semana.push(...local.semana);
      if (faltaClone) plano.clones.push(...local.clones);
      (faltaResumo || faltaClone ? plano.completados : plano.jaExistem).push(numero);
      continue;
    }
    plano.novos.push(numero);
    plano.semana.push(...local.semana);
    plano.clones.push(...local.clones);
  }

  const guardada = temTabela(db, 'emissor_instrucoes_jbs')
    ? db.prepare('SELECT 1 FROM emissor_instrucoes_jbs WHERE instrucao = ? AND inst_filial = ?')
    : null;
  for (const i of historico.instrucoes) {
    if (!instrucaoValida(i)) plano.invalidos.push(`instrução ${i.instrucao}`);
    else if (!guardada?.get(i.instrucao, i.inst_filial)) plano.instrucoes.push(i);
  }
  return plano;
}

/** Marca o clone como vindo do Emissor Local: as cargas dele já vieram das planilhas. */
const marcado = (clone) => {
  const payload = JSON.parse(clone.payload);
  return {
    numero: clone.numero,
    categoria: clone.categoria ?? categoriaDoClone(payload),
    criado_em: clone.criado_em,
    payload: JSON.stringify({
      ...payload,
      categoria: clone.categoria ?? categoriaDoClone(payload),
      importado: 'emissor-local',
    }),
  };
};

/** Grava o plano numa transação só. Devolve quantos pedidos e instruções entraram. */
export function importarHistorico(db, plano) {
  db.exec(TABELA_INSTRUCOES);
  const inserir = (tabela, colunas, linhas) => {
    const comando = db.prepare(
      `INSERT OR IGNORE INTO ${tabela} (${colunas.join(', ')}) VALUES (${colunas.map(() => '?').join(', ')})`,
    );
    return linhas.reduce((soma, linha) => soma + Number(comando.run(...colunas.map((c) => linha[c])).changes), 0);
  };
  db.exec('BEGIN IMMEDIATE');
  try {
    inserir('emissor_pedidos_semana', COLUNAS.semana, plano.semana);
    inserir('emissor_pedidos_clonagem', ['numero', 'categoria', 'criado_em', 'payload'], plano.clones.map(marcado));
    const instrucoes = inserir('emissor_instrucoes_jbs', COLUNAS.instrucoes, plano.instrucoes);
    db.exec('COMMIT');
    return { pedidos: plano.novos.length, instrucoes };
  } catch (erro) {
    db.exec('ROLLBACK');
    throw erro;
  }
}
