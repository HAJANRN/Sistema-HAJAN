/**
 * Renumerar e excluir pedidos da guia Cargas (Administração e TI). Esses pedidos nascem das
 * planilhas do S:, que continuam lá com o número antigo e são lidas de novo: pedidos_ajustes
 * guarda o que foi decidido aqui, e o importador respeita.
 */
import { backupDoBanco } from '../emissor/emissorImportar.js';
import { gravar } from '../emissor/emissorBanco.js';
import { orderIdOf } from '../parsers/orderXlsx.js';

const erro = (mensagem, status = 400) => Object.assign(new Error(mensagem), { status, publico: true });

let pronto = false;
function banco() {
  const db = gravar();
  if (!pronto) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS pedidos_ajustes (
        id_planilha TEXT PRIMARY KEY,
        id_atual TEXT,
        numero INTEGER,
        alterado_em TEXT NOT NULL
      )
    `);
    pronto = true;
  }
  return db;
}

/**
 * Como o pedido lido de um arquivo entra no sistema: igual, com o número novo, ou `null` quando
 * foi excluído.
 */
export function ajusteDoArquivo(pedido, db = banco()) {
  const ajuste = db.prepare('SELECT id_atual, numero FROM pedidos_ajustes WHERE id_planilha = ?').get(pedido.id);
  if (!ajuste) return pedido;
  return ajuste.id_atual ? { ...pedido, id: ajuste.id_atual, number: ajuste.numero } : null;
}

const temTabela = (db, nome) => Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(nome));

function transacao(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const resultado = fn();
    db.exec('COMMIT');
    return resultado;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

function pedidoDe(db, id) {
  const pedido = db.prepare('SELECT * FROM orders WHERE id = ?').get(String(id));
  if (!pedido) throw erro('pedido não encontrado', 404);
  return pedido;
}

const anotar = (db, idPlanilha, idAtual, numero) =>
  db
    .prepare('INSERT OR REPLACE INTO pedidos_ajustes (id_planilha, id_atual, numero, alterado_em) VALUES (?, ?, ?, ?)')
    .run(idPlanilha, idAtual, numero, new Date().toISOString());

/** Previsão calculada pertence ao número antigo: sai e é refeita. */
function esquecerPrevisao(db, id) {
  for (const tabela of ['previsao_maps', 'previsao_maps_falhas']) {
    if (temTabela(db, tabela)) db.prepare(`DELETE FROM ${tabela} WHERE order_id = ?`).run(id);
  }
}

/** Um pedido novo com o número de um que foi excluído não herda a exclusão. */
export function esquecerExclusao(id, db = banco(), { qualquerRevisao = false } = {}) {
  const alvo = qualquerRevisao ? id.replace(/-r\d+-/, '-r%-') : id;
  db.prepare('DELETE FROM pedidos_ajustes WHERE id_planilha LIKE ? AND id_atual IS NULL').run(alvo);
}

/**
 * O cartão deste pedido (em qualquer revisão) foi excluído ou renumerado em Cargas desde `desde`?
 * O pedido gerado é sempre R0, e o ajuste pode estar na revisão da planilha.
 */
export function mexidaEmCargas({ id }, desde, db = banco()) {
  const qualquerRevisao = id.replace(/-r0-/, '-r%-');
  return Boolean(
    db.prepare('SELECT 1 FROM pedidos_ajustes WHERE id_planilha LIKE ? AND alterado_em >= ?').get(qualquerRevisao, desde),
  );
}

/** Troca o id (e o número) de uma carga levando entregas, anexos e faturamento. */
export function moverCarga(db, idAntigo, idNovo, numero) {
  db.exec('SAVEPOINT mover_carga');
  try {
    const colunas = db.prepare('PRAGMA table_info(orders)').all().map((c) => c.name);
    const trocadas = colunas.filter((c) => c === 'id' || c === 'number');
    const valores = colunas.map((c) => (trocadas.includes(c) ? '?' : c));
    db.prepare(`INSERT INTO orders (${colunas.join(', ')}) SELECT ${valores.join(', ')} FROM orders WHERE id = ?`).run(
      ...trocadas.map((c) => (c === 'id' ? idNovo : numero)),
      idAntigo,
    );
    for (const tabela of ['deliveries', 'attachments', 'billing', 'files']) {
      db.prepare(`UPDATE ${tabela} SET order_id = ? WHERE order_id = ?`).run(idNovo, idAntigo);
    }
    esquecerPrevisao(db, idAntigo);
    if (temTabela(db, 'pcs_montagens')) db.prepare('UPDATE pcs_montagens SET pedido_id = ? WHERE pedido_id = ?').run(idNovo, idAntigo);
    db.prepare('DELETE FROM orders WHERE id = ?').run(idAntigo);
    db.exec('RELEASE mover_carga');
  } catch (e) {
    db.exec('ROLLBACK TO mover_carga');
    db.exec('RELEASE mover_carga');
    throw e;
  }
}

export function excluirCarga(id, db = banco()) {
  const pedido = pedidoDe(db, id);
  backupDoBanco(db);
  transacao(db, () => {
    // planilhas que já apontavam para este pedido passam a ser ignoradas também
    db.prepare('UPDATE pedidos_ajustes SET id_atual = NULL, numero = NULL WHERE id_atual = ?').run(pedido.id);
    anotar(db, pedido.id, null, null);
    esquecerPrevisao(db, pedido.id);
    if (temTabela(db, 'pcs_montagens')) db.prepare('UPDATE pcs_montagens SET pedido_id = NULL WHERE pedido_id = ?').run(pedido.id);
    // entregas, anexos e faturamento saem junto (ON DELETE CASCADE)
    db.prepare('DELETE FROM orders WHERE id = ?').run(pedido.id);
  });
  return { numero: pedido.number };
}

/**
 * Número trocado pela tela de Cargas. O cartão que nasceu de um pedido gerado leva junto o Histórico
 * (e o PDF); o que veio de planilha só muda aqui.
 */
export async function renumerarPelaCarga(id, numeroNovo, renumerarEmitido, db = banco()) {
  const pedido = pedidoDe(db, id);
  const categoria = pedido.type === 'PCS' ? 'PÇS' : pedido.type;
  const gerado =
    !pedido.source_file &&
    db.prepare('SELECT categoria FROM emissor_pedidos_clonagem WHERE numero = ?').all(String(pedido.number))
      .some((linha) => String(linha.categoria).includes(categoria));
  if (!gerado) return renumerarCarga(id, numeroNovo, db);

  const { numero, novoId } = destinoDe(db, pedido, numeroNovo);
  const { avisos } = await renumerarEmitido(String(pedido.number), String(numero), categoria, db);
  return { id: novoId, numero, avisos };
}

/** Confere o número novo e diz que id o cartão passa a ter. */
function destinoDe(db, pedido, numeroNovo) {
  const texto = String(numeroNovo ?? '').trim();
  if (!/^\d{1,10}$/.test(texto) || Number(texto) === 0) throw erro('número do pedido inválido (só dígitos)');
  const numero = Number(texto);
  if (numero === pedido.number) throw erro('o pedido já tem esse número');
  const novoId = orderIdOf({ type: pedido.type, number: numero, revision: pedido.revision, route: pedido.route });
  if (db.prepare('SELECT 1 FROM orders WHERE id = ?').get(novoId)) {
    throw erro(`já existe o pedido ${numero} nessa rota`, 409);
  }
  return { numero, novoId };
}

export function renumerarCarga(id, numeroNovo, db = banco()) {
  const pedido = pedidoDe(db, id);
  const { numero, novoId } = destinoDe(db, pedido, numeroNovo);
  backupDoBanco(db);
  transacao(db, () => {
    moverCarga(db, pedido.id, novoId, numero);
    db.prepare('UPDATE pedidos_ajustes SET id_atual = ?, numero = ? WHERE id_atual = ?').run(novoId, numero, pedido.id);
    // o número novo pode ser a volta de uma renumeração (ou de um excluído): deixa de ter ajuste
    db.prepare('DELETE FROM pedidos_ajustes WHERE id_planilha = ?').run(novoId);
    anotar(db, pedido.id, novoId, numero);
  });
  return { id: novoId, numero };
}

/** Troca o cliente de uma entrega (venda para um, entrega em outro). Status e anexos ficam. */
export function renomearEntrega(id, seq, nome, db = banco()) {
  const novo = String(nome ?? '').trim();
  if (!novo || novo.length > 200) throw erro('informe o nome do cliente (até 200 caracteres)');
  const pedido = pedidoDe(db, id);
  const { changes } = db.prepare('UPDATE deliveries SET name = ? WHERE order_id = ? AND seq = ?').run(novo, pedido.id, Number(seq));
  if (!changes) throw erro('entrega não encontrada', 404);
  return { id: pedido.id, seq: Number(seq), nome: novo };
}

