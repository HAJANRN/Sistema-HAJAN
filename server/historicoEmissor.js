/**
 * Importação, uma vez, do histórico do Emissor Local (`hajan_pedidos.db`): o site passa a saber
 * o que já foi pedido. Só acrescenta: nada do que já existe no site é alterado.
 */
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { TABELA_INSTRUCOES } from './emissorJbs.js';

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
  const noBanco = new Set(historico.clones.map((r) => String(r.numero)));
  const daPasta = arquivos.map(({ nome, texto }) => {
    const payload = lerJson(texto);
    return {
      numero: String(payload?.numero ?? nome.replace(/\.json$/i, '')),
      criado_em: momentoDe(payload?.data_pedido) || momentoDe(payload?.data_embarque),
      payload: texto,
    };
  });
  return { ...historico, clones: [...historico.clones, ...daPasta.filter((c) => !noBanco.has(c.numero))] };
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
  (r.categoria === 'CXS' || r.categoria === 'PÇS') &&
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

/** Separa, por nº de pedido, o que entra do que já existe, conflita ou veio quebrado. */
export function planejarImportacao(db, historico) {
  const porNumero = new Map();
  const doNumero = (numero) => {
    const chave = String(numero);
    if (!porNumero.has(chave)) porNumero.set(chave, { semana: [], clones: [] });
    return porNumero.get(chave);
  };
  for (const linha of historico.semana) doNumero(linha.numero).semana.push(linha);
  for (const linha of historico.clones) doNumero(linha.numero).clones.push(linha);

  const semanaDoSite = db.prepare('SELECT sigla, data_embarque FROM emissor_pedidos_semana WHERE numero = ?');
  const cloneDoSite = db.prepare('SELECT payload FROM emissor_pedidos_clonagem WHERE numero = ?');
  const plano = {
    novos: [], jaExistem: [], completados: [], conflitos: [], invalidos: [], semana: [], clones: [], instrucoes: [],
  };

  for (const [numero, local] of porNumero) {
    if (!NUMERO.test(numero) || !local.semana.every(linhaValida) || !local.clones.every(cloneValido)) {
      plano.invalidos.push(numero);
      continue;
    }
    const noSite = semanaDoSite.all(numero);
    const clone = cloneDoSite.get(numero);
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
const marcado = (clone) => ({
  ...clone,
  payload: JSON.stringify({ ...JSON.parse(clone.payload), importado: 'emissor-local' }),
});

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
    inserir('emissor_pedidos_clonagem', COLUNAS.clones, plano.clones.map(marcado));
    const instrucoes = inserir('emissor_instrucoes_jbs', COLUNAS.instrucoes, plano.instrucoes);
    db.exec('COMMIT');
    return { pedidos: plano.novos.length, instrucoes };
  } catch (erro) {
    db.exec('ROLLBACK');
    throw erro;
  }
}
