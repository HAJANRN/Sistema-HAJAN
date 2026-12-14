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

function ehJson(texto) {
  try {
    JSON.parse(texto);
    return true;
  } catch {
    return false;
  }
}

const temTabela = (db, nome) =>
  Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(nome));

const unidadeDoPayload = (payload) =>
  String(JSON.parse(payload)?.unidade ?? '').split(' - ')[0].trim().toUpperCase();

/** O pedido do site com o mesmo nº é este mesmo (e não outro que reusou o número)? */
function mesmoPedido(local, noSite, cloneNoSite) {
  const chaveDe = (r) => `${r.sigla}|${r.data_embarque}`;
  if (noSite.length) {
    const doSite = new Set(noSite.map(chaveDe));
    return local.semana.every((r) => doSite.has(chaveDe(r)));
  }
  if (!ehJson(cloneNoSite)) return false;
  const sigla = unidadeDoPayload(cloneNoSite);
  return local.semana.every((r) => r.sigla === sigla);
}

const linhaValida = (r) =>
  DATA_ISO.test(r.data_embarque) && DATA_ISO.test(r.data_entrega) && ehJson(r.linhas);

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
  const plano = { novos: [], jaExistem: [], conflitos: [], invalidos: [], semana: [], clones: [], instrucoes: [] };

  for (const [numero, local] of porNumero) {
    if (!NUMERO.test(numero) || !local.semana.every(linhaValida) || !local.clones.every((c) => ehJson(c.payload))) {
      plano.invalidos.push(numero);
      continue;
    }
    const noSite = semanaDoSite.all(numero);
    const clone = cloneDoSite.get(numero);
    if (noSite.length || clone) {
      (mesmoPedido(local, noSite, clone?.payload) ? plano.jaExistem : plano.conflitos).push(numero);
      continue;
    }
    plano.novos.push(numero);
    plano.semana.push(...local.semana);
    plano.clones.push(...local.clones);
  }

  const guardada = temTabela(db, 'emissor_instrucoes_jbs')
    ? db.prepare('SELECT 1 FROM emissor_instrucoes_jbs WHERE instrucao = ? AND inst_filial = ?')
    : null;
  plano.instrucoes = historico.instrucoes.filter((i) => !guardada?.get(i.instrucao, i.inst_filial));
  return plano;
}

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
    inserir('emissor_pedidos_clonagem', COLUNAS.clones, plano.clones);
    const instrucoes = inserir('emissor_instrucoes_jbs', COLUNAS.instrucoes, plano.instrucoes);
    db.exec('COMMIT');
    return { pedidos: plano.novos.length, instrucoes };
  } catch (erro) {
    db.exec('ROLLBACK');
    throw erro;
  }
}
