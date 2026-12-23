/**
 * Vendas de grandes contas registradas pelo time de vendas. Cada venda vira a planilha
 * "Pedidos - Grandes Contas" (planilhaGrandesContas.js) que é enviada à JBS.
 */
import { gravar } from '../emissor/emissorBanco.js';
import { MAX_CLIENTES, MAX_PRODUTOS } from './planilhaGrandesContas.js';

export function prepararVendas(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS vendas_jbs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      embarque TEXT NOT NULL,
      empresa TEXT NOT NULL,
      pedido_mae TEXT,
      vendedor TEXT,
      dados TEXT NOT NULL,
      criado_em TEXT NOT NULL,
      atualizado_em TEXT NOT NULL
    );
  `);
  return db;
}

let pronto = false;
function banco() {
  const db = gravar();
  if (!pronto) {
    prepararVendas(db);
    pronto = true;
  }
  return db;
}

const erro = (mensagem, status = 400) => Object.assign(new Error(mensagem), { status });
const agora = () => new Date().toISOString();
const texto = (valor, limite = 120) => String(valor ?? '').trim().slice(0, limite);
const numero = (valor) => {
  const n = Number(valor);
  return Number.isFinite(n) ? n : 0;
};

const itemVazio = (item) =>
  !texto(item?.codigo) && !texto(item?.nome) && !(Array.isArray(item?.qtds) && item.qtds.some((q) => numero(q) !== 0));

/** Confere e normaliza uma venda vinda da tela. */
export function validarVenda(entrada) {
  const embarque = texto(entrada?.embarque, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(embarque)) throw erro('informe a data de embarque');
  const empresa = texto(entrada?.empresa, 40);
  if (!empresa) throw erro('informe a empresa');

  const clientesEntrada = Array.isArray(entrada?.clientes) ? entrada.clientes : [];
  if (clientesEntrada.length === 0) throw erro('inclua pelo menos um cliente');
  if (clientesEntrada.length > MAX_CLIENTES) throw erro(`a planilha comporta até ${MAX_CLIENTES} clientes`);
  const clientes = clientesEntrada.map((c, i) => {
    const terceiro = texto(c?.terceiro, 20);
    if (!terceiro) throw erro(`cliente ${i + 1}: informe o terceiro cód`);
    return { terceiro, nome: texto(c?.nome), loja: texto(c?.loja, 60), pedido_cliente: texto(c?.pedido_cliente, 40) };
  });

  const itensEntrada = (Array.isArray(entrada?.itens) ? entrada.itens : []).filter((item) => !itemVazio(item));
  if (itensEntrada.length === 0) throw erro('inclua pelo menos um produto');
  if (itensEntrada.length > MAX_PRODUTOS) throw erro(`a planilha comporta até ${MAX_PRODUTOS} produtos`);
  const itens = itensEntrada.map((item, i) => {
    const rotulo = `produto ${i + 1}`;
    const codigo = texto(item.codigo, 20);
    if (!codigo) throw erro(`${rotulo}: informe o cód JBS`);
    const qtds = clientes.map((_, c) => numero(item.qtds?.[c]));
    if (qtds.some((q) => q < 0)) throw erro(`${rotulo}: quantidade não pode ser negativa`);
    if (!qtds.some((q) => q > 0)) throw erro(`${rotulo}: informe a quantidade de algum cliente`);
    const preco = numero(item.preco);
    if (preco < 0) throw erro(`${rotulo}: preço não pode ser negativo`);
    return {
      codigo,
      nome: texto(item.nome),
      preco,
      unidade_cod: texto(item.unidade_cod, 5),
      unidade: texto(item.unidade, 10),
      min: numero(item.min),
      max: numero(item.max),
      qtds,
    };
  });

  return {
    embarque,
    empresa,
    pedido_mae: texto(entrada?.pedido_mae, 30),
    vendedor: texto(entrada?.vendedor, 60),
    clientes,
    itens,
  };
}

const totalQtd = (itens) => itens.reduce((soma, item) => soma + item.qtds.reduce((a, b) => a + b, 0), 0);

function deLinha(linha) {
  const dados = JSON.parse(linha.dados);
  return {
    id: linha.id,
    embarque: linha.embarque,
    empresa: linha.empresa,
    pedido_mae: linha.pedido_mae ?? '',
    vendedor: linha.vendedor ?? '',
    clientes: dados.clientes,
    itens: dados.itens,
    total_qtd: totalQtd(dados.itens),
    criado_em: linha.criado_em,
    atualizado_em: linha.atualizado_em,
  };
}

export function listarVendas(db = banco()) {
  return db
    .prepare('SELECT * FROM vendas_jbs ORDER BY embarque DESC, id DESC')
    .all()
    .map(deLinha)
    .map(({ clientes, itens, ...resto }) => ({ ...resto, clientes: clientes.length, produtos: itens.length }));
}

export function obterVenda(id, db = banco()) {
  const linha = db.prepare('SELECT * FROM vendas_jbs WHERE id = ?').get(id);
  if (!linha) throw erro('venda não encontrada', 404);
  return deLinha(linha);
}

export function salvarVenda(entrada, id = null, db = banco()) {
  const v = validarVenda(entrada);
  const dados = JSON.stringify({ clientes: v.clientes, itens: v.itens });
  const quando = agora();
  if (id == null) {
    const { lastInsertRowid } = db
      .prepare(
        `INSERT INTO vendas_jbs (embarque, empresa, pedido_mae, vendedor, dados, criado_em, atualizado_em)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(v.embarque, v.empresa, v.pedido_mae, v.vendedor, dados, quando, quando);
    return obterVenda(Number(lastInsertRowid), db);
  }
  const { changes } = db
    .prepare('UPDATE vendas_jbs SET embarque = ?, empresa = ?, pedido_mae = ?, vendedor = ?, dados = ?, atualizado_em = ? WHERE id = ?')
    .run(v.embarque, v.empresa, v.pedido_mae, v.vendedor, dados, quando, id);
  if (!changes) throw erro('venda não encontrada', 404);
  return obterVenda(id, db);
}

export function apagarVenda(id, db = banco()) {
  const { changes } = db.prepare('DELETE FROM vendas_jbs WHERE id = ?').run(id);
  if (!changes) throw erro('venda não encontrada', 404);
  return true;
}
